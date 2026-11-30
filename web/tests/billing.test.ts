// Billing: plan mapping, subscription application and webhook signature/dedupe against a local SQLite file.
import {afterAll, beforeAll, describe, expect, test} from "bun:test"
import {createHmac} from "node:crypto"
import {mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import path from "node:path"

// Billing errors go through Nitro's auto-imported createError; stub it for the unit tests.
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const {createId} = await import("../server/data/ids")
const {getFamily, getUser, insertFamily, insertMcpConnection, insertUser, updateFamily} = await import("../server/data/records")
const {closeDatabase, one} = await import("../server/data/sql")
const {applySubscription, createCheckoutSession, getCreem, handleWebhook, isBillingConfigured, paidPeriodEur, planForProduct, reactivateSubscription, refreshPlanPrices, resetCreem, scheduleDowngrade, upgradeDiscountPercent} =
    await import("../server/domain/billing/creem")
const {CreemError} = await import("creem/models/errors")
const {planPriceEur, resetPlanPrices, setPlanPriceEur} = await import("../server/domain/billing/prices")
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
    external_id: null,
    metadata: null,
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
    settings.security.sessionSecret = "billing-test-secret"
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
    test("resetCreem replaces the client and ignores prices still loading for the previous configuration", async () => {
        const oldClient = getCreem()
        const {promise, resolve} = Promise.withResolvers<{price: number; currency: string}>()
        const originalGet = oldClient.products.get
        Object.assign(oldClient.products, {get: () => promise})
        try {
            setPlanPriceEur("plus", 45)
            const refresh = refreshPlanPrices()
            resetCreem()
            expect(getCreem()).not.toBe(oldClient)
            expect(planPriceEur("plus", 99)).toBe(99)
            resolve({price: 4500, currency: "EUR"})
            await refresh
            expect(planPriceEur("plus", 99)).toBe(99)
        } finally {
            Object.assign(oldClient.products, {get: originalGet})
            resetCreem()
        }
    })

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

    test("refreshPlanPrices fetches each product with a timeout and keeps the settings price on failure", async () => {
        const settings = getSettings()
        const creem = getCreem()
        const originalGet = creem.products.get
        const requests: {productId: string; timeoutMs?: number}[] = []
        Object.assign(creem.products, {
            get: async (productId: string, options?: {timeoutMs?: number}) => {
                requests.push({productId, timeoutMs: options?.timeoutMs})
                if (productId === "prod_max") {
                    throw new Error("The operation timed out")
                }
                return {price: 4500, currency: "EUR"}
            }
        })
        try {
            resetPlanPrices()
            await refreshPlanPrices()
            expect(requests.sort((a, b) => a.productId.localeCompare(b.productId))).toEqual([
                {productId: "prod_max", timeoutMs: 5000},
                {productId: "prod_plus", timeoutMs: 5000}
            ])
            expect(planPriceEur("plus", settings.plans.plus.priceEur)).toBe(45)
            expect(planPriceEur("max", settings.plans.max.priceEur)).toBe(settings.plans.max.priceEur)
        } finally {
            Object.assign(creem.products, {get: originalGet})
            resetPlanPrices()
        }
    })

    test("the billing plugin does not wait for Creem to start the server", async () => {
        ;(globalThis as Record<string, unknown>).defineNitroPlugin = (plugin: unknown) => plugin
        const {default: plugin} = (await import("../server/plugins/billing")) as unknown as {default: () => unknown}
        const creem = getCreem()
        const originalGet = creem.products.get
        let fetches = 0
        // A Creem that never answers must not block the plugin.
        Object.assign(creem.products, {get: () => (fetches++, new Promise(() => {}))})
        try {
            expect(plugin()).toBeUndefined()
            expect(fetches).toBe(2)
        } finally {
            Object.assign(creem.products, {get: originalGet})
            resetPlanPrices()
        }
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

describe("downgrade to Free", () => {
    test("schedules the cancellation at the period end, keeps the plan until then and can be undone", async () => {
        const periodEnd = new Date(Date.now() + 90 * 86400000)
        const familyId = await seedFamily({plan: "plus", creemCustomerId: "cus_down", creemSubscriptionId: "sub_down", creemSubscriptionStatus: "active"})
        const calls: unknown[][] = []
        const entity = (status: string) => ({id: "sub_down", customer: "cus_down", product: "prod_plus", status, currentPeriodEndDate: periodEnd, metadata: {familyId}})
        Object.assign(getCreem().subscriptions, {
            // Creem may answer before the status changes: the family still records the scheduled cancellation.
            cancel: async (...args: unknown[]) => (calls.push(["cancel", ...args]), entity("active")),
            resume: async (...args: unknown[]) => (calls.push(["resume", ...args]), entity("active"))
        })

        await scheduleDowngrade((await getFamily(familyId))!)
        expect(calls[0]).toEqual(["cancel", "sub_down", {mode: "scheduled", onExecute: "cancel"}])
        let family = (await getFamily(familyId))!
        expect(family.creemSubscriptionStatus).toBe("scheduled_cancel")
        expect(family.planPeriodEnd?.getTime()).toBe(periodEnd.getTime())
        expect(effectivePlan(family)).toBe("plus")
        await expect(scheduleDowngrade(family)).rejects.toMatchObject({statusCode: 409})

        await reactivateSubscription(family)
        expect(calls[1]).toEqual(["resume", "sub_down"])
        family = (await getFamily(familyId))!
        expect(family.creemSubscriptionStatus).toBe("active")
        await expect(reactivateSubscription(family)).rejects.toMatchObject({statusCode: 409})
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

describe("Plus to Max upgrade", () => {
    const owner = {_id: createId(), email: "Parent@Example.com", displayName: "Parent"} as Parameters<typeof createCheckoutSession>[1]
    const periodStart = new Date(Date.now() - 61 * 86400000)
    const periodEnd = new Date(periodStart.getTime() + 365 * 86400000)

    // Stub the Creem calls of the upgrade checkout; discounts live in an in-memory map keyed by code.
    function stubCreem(discounts: Map<string, Record<string, unknown>>, subscriptionOver: Record<string, unknown> = {}) {
        const calls = {created: [] as Record<string, unknown>[], checkouts: [] as Record<string, unknown>[], cancelled: [] as string[]}
        const creem = getCreem()
        Object.assign(creem.subscriptions, {
            get: async (id: string) => ({id, product: "prod_plus", customer: "cus_up", status: "active", currentPeriodStartDate: periodStart, currentPeriodEndDate: periodEnd, ...subscriptionOver}),
            cancel: async (id: string) => calls.cancelled.push(id)
        })
        Object.assign(creem.discounts, {
            get: async (_id: undefined, code: string) => {
                const found = discounts.get(code)
                if (!found) {
                    throw new CreemError("Not found", {response: new Response("", {status: 404}), request: new Request("https://test-api.creem.io"), body: ""})
                }
                return found
            },
            create: async (request: Record<string, unknown>) => {
                calls.created.push(request)
                discounts.set(request.code as string, {...request, status: "active", redeemCount: 0})
                return request
            }
        })
        Object.assign(creem.checkouts, {
            create: async (request: Record<string, unknown>) => {
                calls.checkouts.push(request)
                return {id: "ch_up", checkoutUrl: "https://checkout.example/ch_up"}
            }
        })
        return calls
    }

    test("upgradeDiscountPercent credits the unused Plus time minus the admin fee", () => {
        resetPlanPrices()
        const start = new Date("2026-01-01T00:00:00.000Z")
        const end = new Date("2027-01-01T00:00:00.000Z")
        // 10 of 12 months left: (83.3% - 15%) of 39 EUR = 26.6 EUR, 45% of 59 EUR.
        expect(upgradeDiscountPercent(start, end, new Date(start.getTime() + (end.getTime() - start.getTime()) / 6))).toBe(45)
        expect(upgradeDiscountPercent(start, end, start)).toBe(56)
        // Less unused time than the fee: no credit.
        expect(upgradeDiscountPercent(start, end, new Date("2026-12-15T00:00:00.000Z"))).toBe(0)
        // The amount actually paid replaces the current Plus price: (100% - 15%) of 19.50 EUR = 16.58 EUR, 28% of 59 EUR.
        expect(upgradeDiscountPercent(start, end, start, 19.5)).toBe(28)
        setPlanPriceEur("plus", 99)
        expect(upgradeDiscountPercent(start, end, start, 39)).toBe(56)
        resetPlanPrices()
    })

    test("paidPeriodEur reads the last paid EUR transaction of the subscription", async () => {
        const transaction = {id: "tran_1", status: "paid", currency: "EUR", amount: 3900, discountAmount: 1950, taxAmount: 741, amountPaid: 2691, subscription: "sub_paid"}
        const base = {id: "sub_paid", product: "prod_plus", customer: "cus_paid", status: "active"}
        type Entity = Parameters<typeof paidPeriodEur>[0]
        expect(await paidPeriodEur({...base, lastTransaction: transaction} as unknown as Entity)).toBe(19.5)
        expect(await paidPeriodEur({...base, lastTransaction: {...transaction, currency: "USD"}} as unknown as Entity)).toBeUndefined()
        expect(await paidPeriodEur({...base, lastTransaction: {...transaction, status: "refunded"}} as unknown as Entity)).toBeUndefined()
        expect(await paidPeriodEur({...base, lastTransaction: {...transaction, subscription: "sub_other"}} as unknown as Entity)).toBeUndefined()
        expect(await paidPeriodEur(base as unknown as Entity)).toBeUndefined()
        // Only the transaction id: fetched from Creem, and a failed fetch falls back to unknown.
        const creem = getCreem()
        const originalGetById = creem.transactions.getById
        try {
            Object.assign(creem.transactions, {getById: async () => ({...transaction, discountAmount: 0})})
            expect(await paidPeriodEur({...base, lastTransactionId: "tran_1"} as unknown as Entity)).toBe(39)
            Object.assign(creem.transactions, {
                getById: async () => {
                    throw new Error("down")
                }
            })
            expect(await paidPeriodEur({...base, lastTransactionId: "tran_1"} as unknown as Entity)).toBeUndefined()
        } finally {
            Object.assign(creem.transactions, {getById: originalGetById})
        }
    })

    test("the upgrade discount credits the amount paid for the Plus period", async () => {
        const familyId = await seedFamily({plan: "plus", creemCustomerId: "cus_up_paid", creemSubscriptionId: "sub_plus_paid", creemSubscriptionStatus: "active"})
        const lastTransaction = {id: "tran_up", status: "paid", currency: "EUR", amount: 3900, discountAmount: 1950, subscription: "sub_plus_paid"}
        const calls = stubCreem(new Map(), {lastTransaction})
        await createCheckoutSession((await getFamily(familyId))!, owner, "max")
        expect(calls.created[0]!.percentage).toBe(upgradeDiscountPercent(periodStart, periodEnd, new Date(), 19.5))
        expect(calls.created[0]!.percentage).toBeLessThan(upgradeDiscountPercent(periodStart, periodEnd))
    })

    test("an upgrade code for another product is not reused", async () => {
        const familyId = await seedFamily({plan: "plus", creemCustomerId: "cus_up_product", creemSubscriptionId: "sub_plus_product", creemSubscriptionStatus: "active"})
        const family = (await getFamily(familyId))!
        const discounts = new Map<string, Record<string, unknown>>()
        const calls = stubCreem(discounts)
        await createCheckoutSession(family, owner, "max")
        const first = calls.created[0]!
        discounts.set(first.code as string, {...first, status: "active", redeemCount: 0, appliesToProducts: ["prod_old_max"]})
        await createCheckoutSession(family, owner, "max")
        expect(calls.created).toHaveLength(2)
        expect(calls.created[1]!.code).not.toBe(first.code)
        expect(calls.checkouts[1]?.discountCode).toBe(calls.created[1]!.code)
    })

    test("a concurrent upgrade that hits a duplicate code reuses the existing one", async () => {
        const familyId = await seedFamily({plan: "plus", creemCustomerId: "cus_up_race", creemSubscriptionId: "sub_plus_race", creemSubscriptionStatus: "active"})
        const family = (await getFamily(familyId))!
        const discounts = new Map<string, Record<string, unknown>>()
        const calls = stubCreem(discounts)
        const creem = getCreem()
        // The other request creates the code between the lookup and this create.
        Object.assign(creem.discounts, {
            create: async (request: Record<string, unknown>) => {
                calls.created.push(request)
                discounts.set(request.code as string, {...request, status: "active", redeemCount: 0})
                throw new CreemError("Discount code already exists", {response: new Response("", {status: 409}), request: new Request("https://test-api.creem.io"), body: ""})
            }
        })
        expect(await createCheckoutSession(family, owner, "max")).toBe("https://checkout.example/ch_up")
        expect(calls.checkouts[0]?.discountCode).toBe(calls.created[0]!.code)

        // A create failure without any code behind it still fails the checkout.
        const otherFamily = (await getFamily(await seedFamily({plan: "plus", creemCustomerId: "cus_up_fail", creemSubscriptionId: "sub_plus_fail", creemSubscriptionStatus: "active"})))!
        Object.assign(creem.discounts, {
            create: async () => {
                throw new Error("Creem is down")
            }
        })
        await expect(createCheckoutSession(otherFamily, owner, "max")).rejects.toThrow("Creem is down")
    })

    test("creates a single-use discount once, reuses it, and replaces a spent one", async () => {
        const familyId = await seedFamily({plan: "plus", creemCustomerId: "cus_up", creemSubscriptionId: "sub_plus", creemSubscriptionStatus: "active"})
        const family = (await getFamily(familyId))!
        const discounts = new Map<string, Record<string, unknown>>()
        const calls = stubCreem(discounts)

        expect(await createCheckoutSession(family, owner, "max")).toBe("https://checkout.example/ch_up")
        expect(calls.created).toHaveLength(1)
        const created = calls.created[0]!
        expect(created).toMatchObject({type: "percentage", duration: "once", maxRedemptions: 1, appliesToProducts: ["prod_max"]})
        expect((created.code as string).length).toBeLessThanOrEqual(12)
        expect(created.percentage).toBe(upgradeDiscountPercent(periodStart, periodEnd))
        expect((created.expiryDate as Date).getTime() - Date.now()).toBeGreaterThan(6.9 * 86400000)
        expect(calls.checkouts[0]).toMatchObject({productId: "prod_max", discountCode: created.code, metadata: {familyId, plan: "max", replacesSubscriptionId: "sub_plus"}})

        // Resuming an abandoned upgrade reuses the same code.
        await createCheckoutSession(family, owner, "max")
        expect(calls.created).toHaveLength(1)
        expect(calls.checkouts[1]?.discountCode).toBe(created.code)

        // An expired code is replaced by the next one.
        discounts.set(created.code as string, {...created, status: "expired"})
        await createCheckoutSession(family, owner, "max")
        expect(calls.created).toHaveLength(2)
        expect(calls.created[1]!.code).not.toBe(created.code)
        expect(calls.checkouts[2]?.discountCode).toBe(calls.created[1]!.code)

        // Checking out Plus again or a family without a Plus subscription gets no upgrade discount.
        await createCheckoutSession(family, owner, "plus")
        await createCheckoutSession((await getFamily(await seedFamily({creemCustomerId: "cus_free"})))!, owner, "max")
        expect(calls.checkouts[3]).toMatchObject({discountCode: undefined, metadata: {plan: "plus"}})
        expect(calls.checkouts[4]).toMatchObject({discountCode: undefined, metadata: {plan: "max"}})
        expect(calls.checkouts[4]?.metadata).not.toHaveProperty("replacesSubscriptionId")
    })

    test("checkout.completed cancels the replaced Plus subscription and its cancellation keeps Max", async () => {
        const familyId = await seedFamily({plan: "plus", creemCustomerId: "cus_upgrade", creemSubscriptionId: "sub_old_plus", creemSubscriptionStatus: "active"})
        const calls = stubCreem(new Map())
        const customer = {...customerEntity, id: "cus_upgrade"}
        const maxSubscription = {...webhookSubscription(familyId), id: "sub_new_max", customer, product: {...productEntity, id: "prod_max"}}
        const checkout = {id: "ch_upgrade", mode: "test", object: "checkout", status: "completed", product: "prod_max", customer: "cus_upgrade", subscription: maxSubscription, metadata: {familyId, plan: "max", replacesSubscriptionId: "sub_old_plus"}}
        const body = webhookBody("evt_upgrade", "checkout.completed", checkout)
        await handleWebhook(body, sign(body))
        expect(calls.cancelled).toEqual(["sub_old_plus"])
        expect((await getFamily(familyId))!.creemSubscriptionId).toBe("sub_new_max")

        const cancelled = {...webhookSubscription(familyId, "canceled"), id: "sub_old_plus", customer}
        const cancelBody = webhookBody("evt_old_plus_canceled", "subscription.canceled", cancelled)
        await handleWebhook(cancelBody, sign(cancelBody))
        const family = (await getFamily(familyId))!
        expect(family.plan).toBe("max")
        expect(family.creemSubscriptionId).toBe("sub_new_max")
        expect(family.creemReplacedSubscriptionId).toBe("sub_old_plus")
        expect(effectivePlan(family)).toBe("max")

        // Active looking events of the replaced Plus subscription do not bring Plus back either.
        for (const [eventType, status] of [
            ["subscription.update", "active"],
            ["subscription.paid", "active"],
            ["subscription.past_due", "past_due"]
        ] as const) {
            const event = {...webhookSubscription(familyId, status), id: "sub_old_plus", customer}
            const eventBody = webhookBody(`evt_old_plus_${eventType}`, eventType, event)
            await handleWebhook(eventBody, sign(eventBody))
            const current = (await getFamily(familyId))!
            expect(current.plan).toBe("max")
            expect(current.creemSubscriptionId).toBe("sub_new_max")
            expect(current.creemSubscriptionStatus).toBe("active")
        }
    })

    test("checkout.completed ends a Plus scheduled to cancel right away instead of at the period end", async () => {
        const familyId = await seedFamily({plan: "plus", creemCustomerId: "cus_upgrade_sched", creemSubscriptionId: "sub_sched_plus", creemSubscriptionStatus: "scheduled_cancel"})
        const calls = stubCreem(new Map(), {status: "scheduled_cancel"})
        const sequence: string[] = []
        let cancelAttempts = 0
        Object.assign(getCreem().subscriptions, {
            // Creem rejects an immediate cancel on a subscription already scheduled to cancel.
            cancel: async (id: string) => {
                sequence.push("cancel")
                if (cancelAttempts++ === 0) {
                    throw new Error("Subscription is already scheduled for cancellation")
                }
                calls.cancelled.push(id)
            },
            resume: async () => sequence.push("resume")
        })
        const customer = {...customerEntity, id: "cus_upgrade_sched"}
        const maxSubscription = {...webhookSubscription(familyId), id: "sub_sched_max", customer, product: {...productEntity, id: "prod_max"}}
        const checkout = {
            id: "ch_upgrade_sched",
            mode: "test",
            object: "checkout",
            status: "completed",
            product: "prod_max",
            customer: "cus_upgrade_sched",
            subscription: maxSubscription,
            metadata: {familyId, plan: "max", replacesSubscriptionId: "sub_sched_plus"}
        }
        const body = webhookBody("evt_upgrade_sched", "checkout.completed", checkout)
        await handleWebhook(body, sign(body))
        expect(sequence).toEqual(["cancel", "resume", "cancel"])
        expect(calls.cancelled).toEqual(["sub_sched_plus"])
        const family = (await getFamily(familyId))!
        expect(family.plan).toBe("max")
        expect(family.creemSubscriptionId).toBe("sub_sched_max")
    })

    test("a failed cancellation of the replaced Plus subscription is retried on redelivery", async () => {
        const familyId = await seedFamily({plan: "plus", creemCustomerId: "cus_upgrade_retry", creemSubscriptionId: "sub_retry_plus", creemSubscriptionStatus: "active"})
        const calls = stubCreem(new Map())
        let failures = 1
        Object.assign(getCreem().subscriptions, {
            cancel: async (id: string) => {
                if (failures-- > 0) {
                    throw new Error("Creem is down")
                }
                calls.cancelled.push(id)
            }
        })
        const customer = {...customerEntity, id: "cus_upgrade_retry"}
        const maxSubscription = {...webhookSubscription(familyId), id: "sub_retry_max", customer, product: {...productEntity, id: "prod_max"}}
        const checkout = {
            id: "ch_retry",
            mode: "test",
            object: "checkout",
            status: "completed",
            product: "prod_max",
            customer: "cus_upgrade_retry",
            subscription: maxSubscription,
            metadata: {familyId, plan: "max", replacesSubscriptionId: "sub_retry_plus"}
        }
        const body = webhookBody("evt_upgrade_retry", "checkout.completed", checkout)
        await expect(handleWebhook(body, sign(body))).rejects.toThrow("Creem is down")
        expect(calls.cancelled).toEqual([])
        await handleWebhook(body, sign(body))
        expect(calls.cancelled).toEqual(["sub_retry_plus"])
        const family = (await getFamily(familyId))!
        expect(family.plan).toBe("max")
        expect(family.creemSubscriptionId).toBe("sub_retry_max")
    })

    test("a redelivered checkout.completed does not restore a Max cancelled in the meantime", async () => {
        const familyId = await seedFamily({plan: "plus", creemCustomerId: "cus_upgrade_redeliver", creemSubscriptionId: "sub_redeliver_plus", creemSubscriptionStatus: "active"})
        const calls = stubCreem(new Map())
        let failures = 1
        Object.assign(getCreem().subscriptions, {
            cancel: async (id: string) => {
                if (failures-- > 0) {
                    throw new Error("Creem is down")
                }
                calls.cancelled.push(id)
            }
        })
        const customer = {...customerEntity, id: "cus_upgrade_redeliver"}
        const maxSubscription = {...webhookSubscription(familyId), id: "sub_redeliver_max", customer, product: {...productEntity, id: "prod_max"}}
        const checkout = {
            id: "ch_redeliver",
            mode: "test",
            object: "checkout",
            status: "completed",
            product: "prod_max",
            customer: "cus_upgrade_redeliver",
            subscription: maxSubscription,
            metadata: {familyId, plan: "max", replacesSubscriptionId: "sub_redeliver_plus"}
        }
        const body = webhookBody("evt_upgrade_redeliver", "checkout.completed", checkout)
        await expect(handleWebhook(body, sign(body))).rejects.toThrow("Creem is down")

        const canceled = webhookBody("evt_max_canceled", "subscription.canceled", {...maxSubscription, status: "canceled"})
        await handleWebhook(canceled, sign(canceled))
        await handleWebhook(body, sign(body))
        expect(calls.cancelled).toEqual(["sub_redeliver_plus"])
        const family = (await getFamily(familyId))!
        expect(family.creemSubscriptionId).toBe("sub_redeliver_max")
        expect(family.creemSubscriptionStatus).toBe("canceled")
        expect(family.plan).toBe("free")
    })

    test("a redelivered checkout.completed repeats the plan cleanup that failed after the family write", async () => {
        const familyId = await seedFamily({plan: "plus", creemCustomerId: "cus_cleanup", creemSubscriptionId: "sub_cleanup_plus", creemSubscriptionStatus: "active"})
        await updateFamily(familyId, {creemReplacedSubscriptionId: "sub_cleanup_max"})
        const userId = createId()
        const now = new Date()
        await insertUser({_id: userId, email: `${userId}@example.com`, familyId, providers: [], createdAt: now, updatedAt: now})
        await insertMcpConnection({
            _id: createId(),
            userId,
            clientId: "client-cleanup",
            clientName: "Assistant",
            accessTokenHash: "hash-cleanup",
            accessExpiresAt: new Date(now.getTime() + 3600_000),
            refreshTokenHash: "refresh-cleanup",
            refreshExpiresAt: new Date(now.getTime() + 90 * 24 * 3600_000),
            createdAt: now
        })
        stubCreem(new Map())
        const customer = {...customerEntity, id: "cus_cleanup"}
        const plusSubscription = {...webhookSubscription(familyId), id: "sub_cleanup_plus", customer}
        const checkout = {
            id: "ch_cleanup",
            mode: "test",
            object: "checkout",
            status: "completed",
            product: "prod_plus",
            customer: "cus_cleanup",
            subscription: plusSubscription,
            metadata: {familyId, plan: "plus", replacesSubscriptionId: "sub_cleanup_max"}
        }
        const body = webhookBody("evt_cleanup", "checkout.completed", checkout)
        await handleWebhook(body, sign(body))
        expect((await one<{count: number}>(`SELECT COUNT(*) AS count FROM mcp_connections WHERE user_id = ?`, [userId]))!.count).toBe(0)
        expect((await getFamily(familyId))!.plan).toBe("plus")
    })

    test("a family write based on an outdated subscription is rejected", async () => {
        const familyId = await seedFamily({plan: "max", creemSubscriptionId: "sub_current_max", creemSubscriptionStatus: "active"})
        expect(await updateFamily(familyId, {plan: "plus", creemSubscriptionId: "sub_stale_plus"}, "sub_previous")).toBe(false)
        expect((await getFamily(familyId))!.plan).toBe("max")
        expect(await updateFamily(familyId, {creemSubscriptionStatus: "past_due"}, "sub_current_max")).toBe(true)
        expect((await getFamily(familyId))!.creemSubscriptionStatus).toBe("past_due")
    })

    test("a Max subscription event ahead of checkout.completed already ignores the replaced Plus", async () => {
        const familyId = await seedFamily({plan: "plus", creemCustomerId: "cus_upgrade_early", creemSubscriptionId: "sub_early_plus", creemSubscriptionStatus: "active"})
        await applySubscription(subscription({id: "sub_early_max", customer: "cus_upgrade_early", product: "prod_max", metadata: {familyId, replacesSubscriptionId: "sub_early_plus"}}))
        expect((await getFamily(familyId))!.creemReplacedSubscriptionId).toBe("sub_early_plus")
        await applySubscription(subscription({id: "sub_early_plus", customer: "cus_upgrade_early", metadata: {familyId}}), "active")
        await applySubscription(subscription({id: "sub_early_plus", customer: "cus_upgrade_early", metadata: {familyId}}), "canceled")
        const family = (await getFamily(familyId))!
        expect(family.plan).toBe("max")
        expect(family.creemSubscriptionId).toBe("sub_early_max")
        expect(family.creemSubscriptionStatus).toBe("active")
    })
})
