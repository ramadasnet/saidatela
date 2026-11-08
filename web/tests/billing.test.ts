// Billing: plan mapping, subscription application and webhook signature/dedupe against a local SQLite file.
import {afterAll, beforeAll, describe, expect, test} from "bun:test"
import {createHmac} from "node:crypto"
import {mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import path from "node:path"

// Billing errors go through Nitro's auto-imported createError; stub it for the unit tests.
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const {createId} = await import("../server/data/ids")
const {getFamily, insertFamily, updateFamily} = await import("../server/data/records")
const {closeDatabase, one} = await import("../server/data/sql")
const {applySubscription, handleWebhook, isBillingConfigured, planForProduct} = await import("../server/domain/billing/creem")
const {resetPlanPrices, setPlanPriceEur} = await import("../server/domain/billing/prices")
const {effectivePlan, planLimits, publicPlans} = await import("../server/domain/family/entitlement")
const {getSettings, resetSettings} = await import("../server/utils/settings")

const dir = mkdtempSync(path.join(tmpdir(), "saidatela-billing-"))
const previousAppEnv = process.env.APP_ENV
const previousLocalPath = process.env.SDT_database_localPath

// A Creem subscription payload as the SDK delivers it; product and customer can be ids or entities.
function subscription(over: Record<string, unknown> = {}): Parameters<typeof applySubscription>[0] {
    return {id: `sub_${createId()}`, customer: "cus_1", product: "prod_plus", status: "active", ...over} as Parameters<typeof applySubscription>[0]
}

async function seedFamily(over: Record<string, unknown> = {}): Promise<string> {
    const now = new Date()
    const familyId = createId()
    await insertFamily({_id: familyId, name: "Family", ownerUserId: createId(), timezone: "UTC", plan: "free", createdAt: now, updatedAt: now, ...over})
    return familyId
}

// Minimal Creem webhook entities for a signed payload.
const nowIso = "2026-01-01T00:00:00.000Z"
const productEntity = {
    id: "prod_plus",
    mode: "test",
    object: "product",
    name: "Plus",
    description: "Plus plan",
    price: 3900,
    currency: "EUR",
    billing_type: "recurring",
    billing_period: "every-year",
    status: "active",
    tax_mode: "exclusive",
    tax_category: "saas",
    created_at: nowIso,
    updated_at: nowIso
}
const customerEntity = {id: "cus_wh", mode: "test", object: "customer", email: "parent@example.com", country: "DE", created_at: nowIso, updated_at: nowIso}

function webhookSubscription(familyId: string, status = "active") {
    return {
        id: "sub_wh",
        mode: "test",
        object: "subscription",
        product: productEntity,
        customer: customerEntity,
        collection_method: "charge_automatically",
        status,
        current_period_end_date: "2027-01-01T00:00:00.000Z",
        created_at: nowIso,
        updated_at: nowIso,
        metadata: {familyId}
    }
}

function webhookBody(id: string, eventType: string, object: unknown): string {
    return JSON.stringify({id, eventType, created_at: 1700000000, object})
}

function sign(payload: string): string {
    return createHmac("sha256", getSettings().creem.webhookSecret).update(payload).digest("hex")
}

beforeAll(async () => {
    delete process.env.APP_ENV
    process.env.SDT_database_localPath = path.join(dir, "test.sqlite")
    process.env.SDT_database_accountId = ""
    process.env.SDT_database_databaseId = ""
    process.env.SDT_database_apiToken = ""
    resetSettings()
    await closeDatabase()
    const settings = getSettings()
    // Fixed product ids and credentials so billing reads as configured without any network calls.
    settings.creem.apiKey = "creem_test_key"
    settings.creem.webhookSecret = "whsec_test"
    settings.plans.plus.creemProductId = "prod_plus"
    settings.plans.max.creemProductId = "prod_max"
    // The free promo would lift every plan, so these tests run with it switched off.
    settings.promo.endsAt = ""
})

afterAll(async () => {
    await closeDatabase()
    if (previousAppEnv === undefined) {
        delete process.env.APP_ENV
    } else {
        process.env.APP_ENV = previousAppEnv
    }
    if (previousLocalPath === undefined) {
        delete process.env.SDT_database_localPath
    } else {
        process.env.SDT_database_localPath = previousLocalPath
    }
    resetSettings()
    rmSync(dir, {recursive: true, force: true})
})

describe("billing configuration", () => {
    test("planForProduct maps configured product ids to plans", () => {
        expect(planForProduct("prod_plus")).toBe("plus")
        expect(planForProduct("prod_max")).toBe("max")
        expect(planForProduct("prod_unknown")).toBeNull()
        expect(planForProduct(undefined)).toBeNull()
    })

    test("isBillingConfigured needs the api key and at least one product id", () => {
        const settings = getSettings()
        expect(isBillingConfigured()).toBe(true)
        settings.creem.apiKey = ""
        expect(isBillingConfigured()).toBe(false)
        settings.creem.apiKey = "creem_test_key"
        settings.plans.plus.creemProductId = ""
        settings.plans.max.creemProductId = ""
        expect(isBillingConfigured()).toBe(false)
        settings.plans.plus.creemProductId = "prod_plus"
        settings.plans.max.creemProductId = "prod_max"
        expect(isBillingConfigured()).toBe(true)
    })
})

describe("plan prices", () => {
    test("publicPlans and planLimits show the live Creem price once loaded", async () => {
        const settings = getSettings()
        resetPlanPrices()
        expect(publicPlans().plus.priceEur).toBe(settings.plans.plus.priceEur)
        setPlanPriceEur("plus", 45)
        expect(publicPlans().plus.priceEur).toBe(45)
        // Plans without a fetched product keep the settings price.
        expect(publicPlans().max.priceEur).toBe(settings.plans.max.priceEur)
        const familyId = await seedFamily({plan: "plus", creemSubscriptionStatus: "active"})
        expect(planLimits((await getFamily(familyId))!).priceEur).toBe(45)
        resetPlanPrices()
        expect(publicPlans().plus.priceEur).toBe(settings.plans.plus.priceEur)
    })
})

describe("applySubscription", () => {
    test("finds the family by metadata familyId and persists the subscription", async () => {
        const familyId = await seedFamily()
        const periodEnd = new Date("2027-06-01T00:00:00.000Z")
        await applySubscription(subscription({metadata: {familyId}, currentPeriodEndDate: periodEnd}))
        const family = (await getFamily(familyId))!
        expect(family.plan).toBe("plus")
        expect(family.creemCustomerId).toBe("cus_1")
        expect(family.creemSubscriptionId).toBeTruthy()
        expect(family.creemSubscriptionStatus).toBe("active")
        expect(family.creemProductId).toBe("prod_plus")
        expect(family.planPeriodEnd?.toISOString()).toBe(periodEnd.toISOString())
        expect(effectivePlan(family)).toBe("plus")
    })

    test("finds the family by Creem customer id and maps entity product and customer", async () => {
        const familyId = await seedFamily({creemCustomerId: "cus_2"})
        await applySubscription(subscription({id: "sub_2", customer: {id: "cus_2"}, product: {id: "prod_max"}}))
        const family = (await getFamily(familyId))!
        expect(family.plan).toBe("max")
        expect(family.creemSubscriptionId).toBe("sub_2")
        expect(family.creemProductId).toBe("prod_max")
    })

    test("a canceled subscription returns the family to free", async () => {
        const familyId = await seedFamily({plan: "plus", creemCustomerId: "cus_3"})
        await applySubscription(subscription({customer: "cus_3", status: "canceled"}), "canceled")
        const family = (await getFamily(familyId))!
        expect(family.plan).toBe("free")
        expect(family.creemSubscriptionStatus).toBe("canceled")
        expect(effectivePlan(family)).toBe("free")
    })

    test("scheduled_cancel keeps the paid plan entitled until the period ends", async () => {
        const familyId = await seedFamily({plan: "plus", creemCustomerId: "cus_4"})
        await applySubscription(subscription({customer: "cus_4", status: "scheduled_cancel"}), "scheduled_cancel")
        const family = (await getFamily(familyId))!
        expect(family.plan).toBe("plus")
        expect(family.creemSubscriptionStatus).toBe("scheduled_cancel")
        expect(effectivePlan(family)).toBe("plus")
    })

    test("a subscription without a matching family is ignored", async () => {
        await applySubscription(subscription({customer: "cus_nobody"}))
        expect(await getFamily(createId())).toBeNull()
    })
})

describe("handleWebhook", () => {
    test("rejects an invalid signature", async () => {
        await expect(handleWebhook("{}", "bad-signature")).rejects.toMatchObject({statusCode: 400, statusMessage: "Invalid webhook signature"})
    })

    test("applies a subscription event exactly once", async () => {
        const familyId = await seedFamily()
        const body = webhookBody("evt_once", "subscription.active", webhookSubscription(familyId))
        await handleWebhook(body, sign(body))
        expect((await getFamily(familyId))!.plan).toBe("plus")
        // Revert the stored plan; a redelivery of the same event id must not apply it again.
        await updateFamily(familyId, {plan: "free", updatedAt: new Date()})
        await handleWebhook(body, sign(body))
        expect((await getFamily(familyId))!.plan).toBe("free")
        const count = await one<{count: number}>(`SELECT COUNT(*) AS count FROM webhook_events`, [])
        expect(Number(count?.count)).toBe(1)
    })

    test("checkout.completed applies the embedded subscription via the checkout metadata", async () => {
        const familyId = await seedFamily()
        const checkout = {
            id: "ch_1",
            mode: "test",
            object: "checkout",
            status: "completed",
            product: "prod_plus",
            customer: "cus_checkout",
            subscription: {
                id: "sub_checkout",
                mode: "test",
                object: "subscription",
                product: "prod_plus",
                customer: "cus_checkout",
                collection_method: "charge_automatically",
                status: "active",
                created_at: nowIso,
                updated_at: nowIso
            },
            metadata: {familyId}
        }
        const body = webhookBody("evt_checkout", "checkout.completed", checkout)
        await handleWebhook(body, sign(body))
        const family = (await getFamily(familyId))!
        expect(family.plan).toBe("plus")
        expect(family.creemCustomerId).toBe("cus_checkout")
        expect(family.creemSubscriptionId).toBe("sub_checkout")
    })
})
