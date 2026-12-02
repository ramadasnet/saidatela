// Billing: plan mapping, checkout, plan changes, subscription application and webhooks against a local SQLite file.
import {afterAll, beforeAll, describe, expect, test} from "bun:test"
import {createHmac} from "node:crypto"
import {mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import path from "node:path"

// Billing errors go through Nitro's auto-imported createError; stub it for the unit tests.
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const {createId} = await import("../server/data/ids")
const {getFamily, insertFamily, insertMcpConnection, insertUser, updateFamily} = await import("../server/data/records")
const {closeDatabase, one} = await import("../server/data/sql")
const {applySubscription, createPortalSession, getPaddle, handleWebhook, isBillingConfigured, planForProduct, reactivateSubscription, refreshPlanPrices, resetPaddle, scheduleDowngrade, startCheckout} = await import("../server/domain/billing/paddle")
const {planPriceEur, resetPlanPrices, setPlanPriceEur} = await import("../server/domain/billing/prices")
const {effectivePlan, planLimits, publicPlans} = await import("../server/domain/family/entitlement")
const {getSettings, resetSettings} = await import("../server/utils/settings")

const dir = mkdtempSync(path.join(tmpdir(), "saidatela-billing-"))
const previousAppEnv = process.env.APP_ENV
const previousLocalPath = process.env.SDT_database_sqlite_path
const periodEnd = "2027-06-01T00:00:00.000Z"
const owner = {_id: createId(), email: "parent@example.com", displayName: "Parent"} as Parameters<typeof startCheckout>[1]

type Applied = Parameters<typeof applySubscription>[0]

// A Paddle subscription as the SDK returns it, reduced to the fields billing reads.
function subscription(over: Record<string, unknown> = {}, product = "pro_plus") {
    return {
        id: `sub_${createId()}`,
        customerId: `ctm_${createId()}`,
        status: "active",
        currencyCode: "EUR",
        customData: null,
        scheduledChange: null,
        currentBillingPeriod: {startsAt: "2026-06-01T00:00:00.000Z", endsAt: periodEnd},
        items: [{price: {productId: product}}],
        ...over
    } as unknown as Applied
}

const cancelChange = {action: "cancel", effectiveAt: periodEnd, resumeAt: null}

async function seedFamily(over: Record<string, unknown> = {}): Promise<string> {
    const now = new Date()
    const familyId = createId()
    await insertFamily({_id: familyId, name: "Family", ownerUserId: createId(), timezone: "UTC", plan: "free", createdAt: now, updatedAt: now, ...over})
    return familyId
}

// A family on a paid plan and its subscription.
async function seedSubscribed(plan: "plus" | "max" = "plus", over: Record<string, unknown> = {}) {
    const sub = subscription(over, `pro_${plan}`)
    const familyId = await seedFamily({plan, paddleCustomerId: sub.customerId, paddleSubscriptionId: sub.id, paddleSubscriptionStatus: "active"})
    return {sub, familyId}
}

function webhookBody(eventId: string, eventType: string, id: string): string {
    return JSON.stringify({event_id: eventId, event_type: eventType, occurred_at: "2026-01-01T00:00:00.000Z", notification_id: "ntf_1", data: {id, items: [], billing_cycle: {interval: "year", frequency: 1}}})
}

function sign(payload: string, at = Math.floor(Date.now() / 1000)): string {
    return `ts=${at};h1=${createHmac("sha256", getSettings().paddle.webhookSecret).update(`${at}:${payload}`).digest("hex")}`
}

// Answer Paddle's subscription lookups and record the writes.
function stubSubscriptions(current: () => unknown, updated?: unknown) {
    const calls: unknown[][] = []
    Object.assign(getPaddle().subscriptions, {
        get: async () => current(),
        previewUpdate: async (...args: unknown[]) => (calls.push(["preview", ...args]), {immediateTransaction: {details: {totals: {grandTotal: "1650", currencyCode: "EUR"}}}}),
        update: async (...args: unknown[]) => (calls.push(["update", ...args]), updated),
        cancel: async (...args: unknown[]) => (calls.push(["cancel", ...args]), updated)
    })
    return calls
}

beforeAll(async () => {
    delete process.env.APP_ENV
    process.env.SDT_database_sqlite_path = path.join(dir, "test.sqlite")
    process.env.SDT_database_d1_accountId = ""
    process.env.SDT_database_d1_databaseId = ""
    process.env.SDT_database_d1_apiToken = ""
    resetSettings()
    await closeDatabase()
    const settings = getSettings()
    // Fixed ids and credentials so billing reads as configured without any network calls.
    Object.assign(settings.paddle, {apiKey: "pdl_sdbx_test", clientToken: "test_token", webhookSecret: "pdl_ntfset_test", environment: "sandbox"})
    Object.assign(settings.plans.plus.paddle, {productId: "pro_plus", priceId: "pri_plus"})
    Object.assign(settings.plans.max.paddle, {productId: "pro_max", priceId: "pri_max"})
    settings.security.sessionSecret = "billing-test-secret"
    // The free promo would lift every plan, so these tests run with it switched off.
    settings.promo.endsAt = ""
})

afterAll(async () => {
    await closeDatabase()
    for (const [key, value] of [
        ["APP_ENV", previousAppEnv],
        ["SDT_database_sqlite_path", previousLocalPath]
    ] as const) {
        if (value === undefined) {
            delete process.env[key]
        } else {
            process.env[key] = value
        }
    }
    resetSettings()
    rmSync(dir, {recursive: true, force: true})
})

describe("configuration and prices", () => {
    test("maps products to plans", () => {
        expect(planForProduct("pro_plus")).toBe("plus")
        expect(planForProduct("pro_max")).toBe("max")
        expect(planForProduct("pro_unknown")).toBeNull()
        expect(planForProduct(undefined)).toBeNull()
        expect(planForProduct("")).toBeNull()
    })

    test("needs the api key, the client token and one complete plan", () => {
        const settings = structuredClone(getSettings())
        expect(isBillingConfigured(settings)).toBe(true)
        expect(isBillingConfigured({...settings, paddle: {...settings.paddle, apiKey: ""}})).toBe(false)
        expect(isBillingConfigured({...settings, paddle: {...settings.paddle, clientToken: ""}})).toBe(false)
        settings.plans.plus.paddle.priceId = ""
        expect(isBillingConfigured(settings)).toBe(true)
        settings.plans.max.paddle.productId = ""
        expect(isBillingConfigured(settings)).toBe(false)
    })

    test("live EUR prices replace the settings prices, failures keep them", async () => {
        const settings = getSettings()
        resetPlanPrices()
        Object.assign(getPaddle().prices, {
            get: async (id: string) => {
                if (id === "pri_max") {
                    throw new Error("down")
                }
                return {unitPrice: {amount: "4500", currencyCode: "EUR"}}
            }
        })
        await refreshPlanPrices()
        expect(publicPlans().plus.priceEur).toBe(45)
        expect(publicPlans().max.priceEur).toBe(settings.plans.max.priceEur)
        const {familyId} = await seedSubscribed()
        expect(planLimits((await getFamily(familyId))!).priceEur).toBe(45)
        resetPaddle()
        expect(publicPlans().plus.priceEur).toBe(settings.plans.plus.priceEur)
    })

    test("resetPaddle ignores prices still loading for the previous configuration", async () => {
        const {promise, resolve} = Promise.withResolvers<unknown>()
        Object.assign(getPaddle().prices, {get: () => promise})
        setPlanPriceEur("plus", 45)
        const refresh = refreshPlanPrices()
        resetPaddle()
        resolve({unitPrice: {amount: "4500", currencyCode: "EUR"}})
        await refresh
        expect(planPriceEur("plus", 99)).toBe(99)
    })
})

describe("applySubscription", () => {
    test("finds the family by custom data and persists the subscription", async () => {
        const familyId = await seedFamily()
        const sub = subscription({customData: {familyId}})
        await applySubscription(sub)
        const family = (await getFamily(familyId))!
        expect(family).toMatchObject({plan: "plus", paddleCustomerId: sub.customerId, paddleSubscriptionId: sub.id, paddleSubscriptionStatus: "active", paddleProductId: "pro_plus"})
        expect(family.planPeriodEnd?.toISOString()).toBe(periodEnd)
    })

    test("a scheduled cancellation keeps the plan, the cancellation returns the family to Free", async () => {
        const {sub, familyId} = await seedSubscribed()
        await applySubscription({...sub, scheduledChange: cancelChange} as Applied)
        let family = (await getFamily(familyId))!
        expect(family.paddleSubscriptionStatus).toBe("scheduled_cancel")
        expect(effectivePlan(family)).toBe("plus")
        await applySubscription({...sub, status: "canceled", currentBillingPeriod: null})
        family = (await getFamily(familyId))!
        expect(family.paddleSubscriptionStatus).toBe("canceled")
        expect(family.plan).toBe("free")
        expect(family.planPeriodEnd?.toISOString()).toBe(periodEnd)
    })

    test("subscriptions of other products of the same Paddle account are ignored", async () => {
        const {sub, familyId} = await seedSubscribed("max")
        await applySubscription(subscription({customerId: sub.customerId}, "pro_strautomator"))
        await applySubscription(subscription({customerId: sub.customerId, status: "canceled"}, "pro_strautomator"))
        expect(await getFamily(familyId)).toMatchObject({plan: "max", paddleSubscriptionId: sub.id})
    })

    test("a second active subscription does not replace the running one, a new one replaces an ended one", async () => {
        const {sub, familyId} = await seedSubscribed("max")
        const other = subscription({customerId: sub.customerId, customData: {familyId}})
        await applySubscription(other)
        expect((await getFamily(familyId))!.paddleSubscriptionId).toBe(sub.id)
        await applySubscription({...sub, status: "canceled"})
        await applySubscription(other)
        expect(await getFamily(familyId)).toMatchObject({plan: "plus", paddleSubscriptionId: other.id})
        // Late events of the ended one change nothing.
        await applySubscription({...sub, status: "canceled"})
        expect((await getFamily(familyId))!.plan).toBe("plus")
    })

    test("a plan without MCP revokes the connections of the family", async () => {
        const {sub, familyId} = await seedSubscribed("max")
        const userId = createId()
        const now = new Date()
        const later = new Date(now.getTime() + 3600_000)
        await insertUser({_id: userId, email: `${userId}@example.com`, familyId, providers: [], createdAt: now, updatedAt: now})
        await insertMcpConnection({_id: createId(), userId, clientId: "client", clientName: "Assistant", accessTokenHash: "access", accessExpiresAt: later, refreshTokenHash: "refresh", refreshExpiresAt: later, createdAt: now})
        await applySubscription({...sub, items: [{price: {productId: "pro_plus"}}]})
        expect((await one<{count: number}>(`SELECT COUNT(*) AS count FROM mcp_connections WHERE user_id = ?`, [userId]))!.count).toBe(0)
    })

    test("a family write based on an outdated subscription is rejected", async () => {
        const {familyId} = await seedSubscribed("max")
        expect(await updateFamily(familyId, {plan: "plus"}, {id: "sub_previous", updatedAt: null})).toBe(false)
        expect((await getFamily(familyId))!.plan).toBe("max")
    })

    test("a copy older than the applied one does not undo a plan change", async () => {
        const {sub, familyId} = await seedSubscribed("plus")
        await applySubscription({...sub, updatedAt: "2026-06-02T00:00:00.000Z", items: [{price: {productId: "pro_max"}}]})
        await applySubscription({...sub, updatedAt: "2026-06-01T00:00:00.000Z"})
        expect((await getFamily(familyId))!.plan).toBe("max")
        await applySubscription({...sub, updatedAt: "2026-06-03T00:00:00.000Z"})
        expect((await getFamily(familyId))!.plan).toBe("plus")
    })
})

describe("checkout and plan changes", () => {
    test("a new subscription gets a checkout link for the owner's customer", async () => {
        const family = (await getFamily(await seedFamily()))!
        const transactions: Record<string, unknown>[] = []
        const paddle = getPaddle()
        Object.assign(paddle.customers, {list: () => ({next: async () => []}), create: async () => ({id: "ctm_new"})})
        Object.assign(paddle.transactions, {create: async (request: Record<string, unknown>) => (transactions.push(request), {id: "txn_1", checkout: {url: "https://saidatela.com/checkout?_ptxn=txn_1"}})})
        expect(await startCheckout(family, owner, "plus")).toEqual({url: "https://saidatela.com/checkout?_ptxn=txn_1"})
        expect(transactions[0]).toMatchObject({items: [{priceId: "pri_plus", quantity: 1}], customerId: "ctm_new", customData: {familyId: family._id, plan: "plus"}})
        Object.assign(paddle.customers, {list: () => ({next: async () => [{id: "ctm_shared"}]})})
        await startCheckout(family, owner, "max")
        expect(transactions[1]).toMatchObject({customerId: "ctm_shared"})
    })

    test("an upgrade is previewed first and charged only once confirmed", async () => {
        const {sub, familyId} = await seedSubscribed()
        const calls = stubSubscriptions(() => sub, {...sub, items: [{price: {productId: "pro_max"}}]})
        const family = (await getFamily(familyId))!
        expect(await startCheckout(family, owner, "max")).toEqual({change: {dueNow: 16.5, currency: "EUR"}})
        expect(calls.map(([name]) => name)).toEqual(["preview"])
        expect((await getFamily(familyId))!.plan).toBe("plus")
        expect(await startCheckout(family, owner, "max", 16.5)).toEqual({changed: true})
        expect(calls[2]).toEqual(["update", sub.id, {items: [{priceId: "pri_max", quantity: 1}], prorationBillingMode: "prorated_immediately", onPaymentFailure: "prevent_change"}])
        expect((await getFamily(familyId))!.plan).toBe("max")
    })

    test("a change costing more than approved is refused", async () => {
        const {sub, familyId} = await seedSubscribed()
        const calls = stubSubscriptions(() => sub)
        await expect(startCheckout((await getFamily(familyId))!, owner, "max", 0)).rejects.toMatchObject({statusCode: 409})
        expect(calls.map(([name]) => name)).toEqual(["preview"])
    })

    test("switching down is credited on the next bill", async () => {
        const {sub, familyId} = await seedSubscribed("max")
        const calls = stubSubscriptions(() => sub, {...sub, items: [{price: {productId: "pro_plus"}}]})
        await startCheckout((await getFamily(familyId))!, owner, "plus", 16.5)
        expect(calls[1]![2]).toMatchObject({prorationBillingMode: "prorated_next_billing_period"})
    })

    test("the same plan, an open payment and a scheduled cancellation are refused", async () => {
        const {sub, familyId} = await seedSubscribed()
        const family = (await getFamily(familyId))!
        const calls = stubSubscriptions(() => sub)
        await expect(startCheckout(family, owner, "plus", 0)).rejects.toMatchObject({statusCode: 409})
        stubSubscriptions(() => ({...sub, status: "past_due"}))
        await expect(startCheckout(family, owner, "max", 0)).rejects.toMatchObject({statusCode: 409})
        stubSubscriptions(() => ({...sub, scheduledChange: cancelChange}))
        await expect(startCheckout(family, owner, "max", 0)).rejects.toMatchObject({statusCode: 409})
        expect(calls).toEqual([])
    })

    test("the portal opens for the family's customer and subscription", async () => {
        const {sub, familyId} = await seedSubscribed()
        const calls: unknown[][] = []
        Object.assign(getPaddle().customerPortalSessions, {create: async (...args: unknown[]) => (calls.push(args), {urls: {general: {overview: "https://portal.example"}}})})
        expect(await createPortalSession((await getFamily(familyId))!)).toBe("https://portal.example")
        expect(calls).toEqual([[sub.customerId, [sub.id]]])
    })
})

describe("downgrade to Free", () => {
    test("schedules the cancellation at the period end and can be undone", async () => {
        const {sub, familyId} = await seedSubscribed()
        let calls = stubSubscriptions(() => sub, {...sub, scheduledChange: cancelChange})
        await scheduleDowngrade((await getFamily(familyId))!)
        expect(calls[0]).toEqual(["cancel", sub.id, {effectiveFrom: "next_billing_period"}])
        let family = (await getFamily(familyId))!
        expect(family.paddleSubscriptionStatus).toBe("scheduled_cancel")
        expect(effectivePlan(family)).toBe("plus")
        await expect(scheduleDowngrade(family)).rejects.toMatchObject({statusCode: 409})

        calls = stubSubscriptions(() => sub, sub)
        await reactivateSubscription(family)
        expect(calls[0]).toEqual(["update", sub.id, {scheduledChange: null}])
        family = (await getFamily(familyId))!
        expect(family.paddleSubscriptionStatus).toBe("active")
        await expect(reactivateSubscription(family)).rejects.toMatchObject({statusCode: 409})
    })
})

describe("handleWebhook", () => {
    test("rejects an invalid or outdated signature", async () => {
        const body = webhookBody("evt_bad", "subscription.updated", "sub_bad")
        for (const signature of ["bad-signature", "ts=1;h1=00", sign(body, Math.floor(Date.now() / 1000) - 600)]) {
            await expect(handleWebhook(body, signature)).rejects.toMatchObject({statusCode: 400})
        }
    })

    test("applies the current subscription exactly once, whatever the event carries", async () => {
        const familyId = await seedFamily()
        const sub = subscription({customData: {familyId}}, "pro_max")
        stubSubscriptions(() => sub)
        const body = webhookBody("evt_once", "subscription.activated", sub.id)
        await handleWebhook(body, sign(body))
        expect((await getFamily(familyId))!.plan).toBe("max")
        await updateFamily(familyId, {plan: "free", updatedAt: new Date()})
        await handleWebhook(body, sign(body))
        expect((await getFamily(familyId))!.plan).toBe("free")
    })

    test("a failed event is processed again on redelivery", async () => {
        const familyId = await seedFamily()
        const sub = subscription({customData: {familyId}})
        let failures = 1
        stubSubscriptions(() => {
            if (failures-- > 0) {
                throw new Error("Paddle is down")
            }
            return sub
        })
        const body = webhookBody("evt_retry", "subscription.created", sub.id)
        await expect(handleWebhook(body, sign(body))).rejects.toThrow("Paddle is down")
        await handleWebhook(body, sign(body))
        expect((await getFamily(familyId))!.plan).toBe("plus")
    })
})
