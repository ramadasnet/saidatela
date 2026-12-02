// Billing: plan mapping, checkout, plan changes, subscription application and webhooks against a local SQLite file.
import {afterAll, beforeAll, describe, expect, test} from "bun:test"
import {createHmac} from "node:crypto"
import {mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import path from "node:path"
import Stripe from "stripe"

// Billing errors go through Nitro's auto-imported createError; stub it for the unit tests.
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const {createId} = await import("../server/data/ids")
const {getFamily, insertFamily, insertMcpConnection, insertUser, updateFamily} = await import("../server/data/records")
const {closeDatabase, one} = await import("../server/data/sql")
const {applySubscription, createPortalSession, getStripe, handleWebhook, isBillingConfigured, planForProduct, reactivateSubscription, refreshPlanPrices, resetStripe, scheduleDowngrade, startCheckout} = await import("../server/domain/billing/stripe")
const {planPriceEur, resetPlanPrices, setPlanPriceEur} = await import("../server/domain/billing/prices")
const {effectivePlan, planLimits, publicPlans} = await import("../server/domain/family/entitlement")
const {getSettings, resetSettings} = await import("../server/utils/settings")

const dir = mkdtempSync(path.join(tmpdir(), "saidatela-billing-"))
const previousAppEnv = process.env.APP_ENV
const previousLocalPath = process.env.SDT_database_sqlite_path
const periodEnd = "2027-06-01T00:00:00.000Z"
const periodEndSeconds = Date.parse(periodEnd) / 1000
// Read times of subscription copies, in the order they were read.
const readAt = (day: number) => `2026-06-${String(day).padStart(2, "0")}T00:00:00.000Z`
const owner = {_id: createId(), email: "parent@example.com", displayName: "Parent"} as Parameters<typeof startCheckout>[1]

type Applied = Parameters<typeof applySubscription>[0]

// Subscription items of a product, as the Stripe SDK returns them.
const items = (product: string) => ({data: [{id: "si_1", current_period_end: periodEndSeconds, price: {product}}]})

// A Stripe subscription as the SDK returns it, reduced to the fields billing reads.
function subscription(over: Record<string, unknown> = {}, product = "prod_plus") {
    return {
        id: `sub_${createId()}`,
        customer: `cus_${createId()}`,
        status: "active",
        currency: "eur",
        metadata: {},
        cancel_at_period_end: false,
        cancel_at: null,
        ended_at: null,
        items: items(product),
        ...over
    } as unknown as Applied
}

const readNow = () => new Date().toISOString()
const cancelChange = {cancel_at_period_end: true, cancel_at: periodEndSeconds}

async function seedFamily(over: Record<string, unknown> = {}): Promise<string> {
    const now = new Date()
    const familyId = createId()
    await insertFamily({_id: familyId, name: "Family", ownerUserId: createId(), timezone: "UTC", plan: "free", createdAt: now, updatedAt: now, ...over})
    return familyId
}

// A family on a paid plan and its subscription.
async function seedSubscribed(plan: "plus" | "max" = "plus", over: Record<string, unknown> = {}) {
    const sub = subscription(over, `prod_${plan}`)
    const familyId = await seedFamily({plan, stripeCustomerId: sub.customer, stripeSubscriptionId: sub.id, stripeSubscriptionStatus: "active"})
    return {sub, familyId}
}

function webhookBody(eventId: string, eventType: string, object: Record<string, unknown>): string {
    return JSON.stringify({id: eventId, object: "event", type: eventType, created: 1767225600, data: {object}})
}

function sign(payload: string, at = Math.floor(Date.now() / 1000)): string {
    return `t=${at},v1=${createHmac("sha256", getSettings().stripe.webhookSecret).update(`${at}.${payload}`).digest("hex")}`
}

// Answer Stripe's subscription lookups and record the writes.
function stubSubscriptions(current: () => unknown, updated?: unknown) {
    const calls: unknown[][] = []
    Object.assign(getStripe().subscriptions, {
        retrieve: async () => current(),
        update: async (...args: unknown[]) => (calls.push(["update", ...args]), updated)
    })
    Object.assign(getStripe().invoices, {createPreview: async (...args: unknown[]) => (calls.push(["preview", ...args]), {amount_due: 1650, currency: "eur"})})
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
    Object.assign(settings.stripe, {secretKey: "sk_test_billing", webhookSecret: "whsec_test"})
    Object.assign(settings.plans.plus.stripe, {productId: "prod_plus", priceId: "price_plus"})
    Object.assign(settings.plans.max.stripe, {productId: "prod_max", priceId: "price_max"})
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
        expect(planForProduct("prod_plus")).toBe("plus")
        expect(planForProduct("prod_max")).toBe("max")
        expect(planForProduct("prod_unknown")).toBeNull()
        expect(planForProduct(undefined)).toBeNull()
        expect(planForProduct("")).toBeNull()
    })

    test("needs the secret key, the webhook secret and one complete plan", () => {
        const settings = structuredClone(getSettings())
        expect(isBillingConfigured(settings)).toBe(true)
        expect(isBillingConfigured({...settings, stripe: {...settings.stripe, secretKey: ""}})).toBe(false)
        expect(isBillingConfigured({...settings, stripe: {...settings.stripe, webhookSecret: ""}})).toBe(false)
        settings.plans.plus.stripe.priceId = ""
        expect(isBillingConfigured(settings)).toBe(true)
        settings.plans.max.stripe.productId = ""
        expect(isBillingConfigured(settings)).toBe(false)
    })

    test("live EUR prices replace the settings prices, failures keep them", async () => {
        const settings = getSettings()
        resetPlanPrices()
        Object.assign(getStripe().prices, {
            retrieve: async (id: string) => {
                if (id === "price_max") {
                    throw new Error("down")
                }
                return {unit_amount: 4500, currency: "eur"}
            }
        })
        await refreshPlanPrices()
        expect(publicPlans().plus.priceEur).toBe(45)
        expect(publicPlans().max.priceEur).toBe(settings.plans.max.priceEur)
        const {familyId} = await seedSubscribed()
        expect(planLimits((await getFamily(familyId))!).priceEur).toBe(45)
        resetStripe()
        expect(publicPlans().plus.priceEur).toBe(settings.plans.plus.priceEur)
    })

    test("resetStripe ignores prices still loading for the previous configuration", async () => {
        const {promise, resolve} = Promise.withResolvers<unknown>()
        Object.assign(getStripe().prices, {retrieve: () => promise})
        setPlanPriceEur("plus", 45)
        const refresh = refreshPlanPrices()
        resetStripe()
        resolve({unit_amount: 4500, currency: "eur"})
        await refresh
        expect(planPriceEur("plus", 99)).toBe(99)
    })
})

describe("applySubscription", () => {
    test("finds the family by metadata or customer and persists the subscription", async () => {
        const familyId = await seedFamily()
        const sub = subscription({metadata: {familyId}})
        await applySubscription(sub, readNow())
        const family = (await getFamily(familyId))!
        expect(family).toMatchObject({plan: "plus", stripeCustomerId: sub.customer, stripeSubscriptionId: sub.id, stripeSubscriptionStatus: "active", stripeProductId: "prod_plus"})
        expect(family.planPeriodEnd?.toISOString()).toBe(periodEnd)
        // Without metadata, the customer stored when the checkout started identifies the family.
        const byCustomer = await seedFamily({stripeCustomerId: "cus_checkout"})
        await applySubscription(subscription({customer: "cus_checkout"}, "prod_max"), readNow())
        expect((await getFamily(byCustomer))!.plan).toBe("max")
    })

    test("an expanded customer and product are read by id", async () => {
        const familyId = await seedFamily({stripeCustomerId: "cus_expanded"})
        await applySubscription(subscription({customer: {id: "cus_expanded"}, items: items({id: "prod_max"} as unknown as string)}), readNow())
        const family = (await getFamily(familyId))!
        expect(family).toMatchObject({plan: "max", stripeProductId: "prod_max"})
        expect(family.planPeriodEnd?.toISOString()).toBe(periodEnd)
    })

    test("a scheduled cancellation keeps the plan, the cancellation returns the family to Free", async () => {
        const {sub, familyId} = await seedSubscribed()
        await applySubscription({...sub, ...cancelChange}, readNow())
        let family = (await getFamily(familyId))!
        expect(family.stripeSubscriptionStatus).toBe("scheduled_cancel")
        expect(effectivePlan(family)).toBe("plus")
        await applySubscription({...sub, status: "canceled", ended_at: periodEndSeconds}, readNow())
        family = (await getFamily(familyId))!
        expect(family.stripeSubscriptionStatus).toBe("canceled")
        expect(family.plan).toBe("free")
        expect(family.planPeriodEnd?.toISOString()).toBe(periodEnd)
    })

    test("subscriptions of other products of the same Stripe account are ignored", async () => {
        const {sub, familyId} = await seedSubscribed("max")
        await applySubscription(subscription({customer: sub.customer}, "prod_strautomator"), readNow())
        await applySubscription(subscription({customer: sub.customer, status: "canceled"}, "prod_strautomator"), readNow())
        expect(await getFamily(familyId)).toMatchObject({plan: "max", stripeSubscriptionId: sub.id})
    })

    test("a second active subscription does not replace the running one, a new one replaces an ended one", async () => {
        const {sub, familyId} = await seedSubscribed("max")
        const other = subscription({customer: sub.customer, metadata: {familyId}})
        await applySubscription(other, readNow())
        expect((await getFamily(familyId))!.stripeSubscriptionId).toBe(sub.id)
        await applySubscription({...sub, status: "canceled"}, readNow())
        await applySubscription(other, readNow())
        expect(await getFamily(familyId)).toMatchObject({plan: "plus", stripeSubscriptionId: other.id})
        // Late events of the ended one change nothing.
        await applySubscription({...sub, status: "canceled"}, readNow())
        expect((await getFamily(familyId))!.plan).toBe("plus")
    })

    test("a plan without MCP revokes the connections of the family", async () => {
        const {sub, familyId} = await seedSubscribed("max")
        const userId = createId()
        const now = new Date()
        const later = new Date(now.getTime() + 3600_000)
        await insertUser({_id: userId, email: `${userId}@example.com`, familyId, providers: [], createdAt: now, updatedAt: now})
        await insertMcpConnection({_id: createId(), userId, clientId: "client", clientName: "Assistant", accessTokenHash: "access", accessExpiresAt: later, refreshTokenHash: "refresh", refreshExpiresAt: later, createdAt: now})
        await applySubscription({...sub, items: items("prod_plus")}, readNow())
        expect((await one<{count: number}>(`SELECT COUNT(*) AS count FROM mcp_connections WHERE user_id = ?`, [userId]))!.count).toBe(0)
    })

    test("a family write based on an outdated subscription is rejected", async () => {
        const {familyId} = await seedSubscribed("max")
        expect(await updateFamily(familyId, {plan: "plus"}, {id: "sub_previous", readAt: null})).toBe(false)
        expect((await getFamily(familyId))!.plan).toBe("max")
    })

    test("a copy read before the applied one does not undo a plan change", async () => {
        const {sub, familyId} = await seedSubscribed("plus")
        await applySubscription({...sub, items: items("prod_max")}, readAt(2))
        await applySubscription(sub, readAt(1))
        expect((await getFamily(familyId))!.plan).toBe("max")
        await applySubscription(sub, readAt(3))
        expect((await getFamily(familyId))!.plan).toBe("plus")
    })
})

describe("checkout and plan changes", () => {
    test("a new subscription gets a Managed Payments checkout for the family's customer", async () => {
        const familyId = await seedFamily()
        const sessions: Record<string, unknown>[] = []
        const customers: Record<string, unknown>[] = []
        const stripe = getStripe()
        Object.assign(stripe.customers, {create: async (request: Record<string, unknown>) => (customers.push(request), {id: "cus_new"})})
        Object.assign(stripe.checkout.sessions, {create: async (request: Record<string, unknown>) => (sessions.push(request), {id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1"})})
        expect(await startCheckout((await getFamily(familyId))!, owner, "plus")).toEqual({url: "https://checkout.stripe.com/c/pay/cs_1"})
        expect(customers).toEqual([{email: owner.email, name: owner.displayName, metadata: {familyId}}])
        expect(sessions[0]).toMatchObject({
            mode: "subscription",
            managed_payments: {enabled: true},
            line_items: [{price: "price_plus", quantity: 1}],
            customer: "cus_new",
            client_reference_id: familyId,
            subscription_data: {metadata: {familyId, plan: "plus"}}
        })
        // The customer is stored with the family and reused by the next checkout.
        await startCheckout((await getFamily(familyId))!, owner, "max")
        expect(customers).toHaveLength(1)
        expect(sessions[1]).toMatchObject({customer: "cus_new", line_items: [{price: "price_max", quantity: 1}]})
    })

    test("an upgrade is previewed first and charged only once confirmed", async () => {
        const {sub, familyId} = await seedSubscribed()
        const calls = stubSubscriptions(() => sub, {...sub, items: items("prod_max")})
        const family = (await getFamily(familyId))!
        expect(await startCheckout(family, owner, "max")).toEqual({change: {dueNow: 16.5, currency: "EUR"}})
        expect(calls.map(([name]) => name)).toEqual(["preview"])
        expect(calls[0]![1]).toMatchObject({customer: sub.customer, subscription: sub.id, subscription_details: {items: [{id: "si_1", price: "price_max"}], proration_behavior: "always_invoice"}})
        expect((await getFamily(familyId))!.plan).toBe("plus")
        expect(await startCheckout(family, owner, "max", 16.5)).toEqual({changed: true})
        const preview = calls[1]![1] as {subscription_details: {proration_date: number}}
        expect(calls[2]).toEqual(["update", sub.id, {items: [{id: "si_1", price: "price_max"}], proration_behavior: "always_invoice", proration_date: preview.subscription_details.proration_date, payment_behavior: "error_if_incomplete"}])
        expect((await getFamily(familyId))!.plan).toBe("max")
    })

    test("a change costing more than approved is refused", async () => {
        const {sub, familyId} = await seedSubscribed()
        const calls = stubSubscriptions(() => sub)
        await expect(startCheckout((await getFamily(familyId))!, owner, "max", 0)).rejects.toMatchObject({statusCode: 409})
        expect(calls.map(([name]) => name)).toEqual(["preview"])
    })

    test("switching down is credited on the next bill, a trial is never charged", async () => {
        const {sub, familyId} = await seedSubscribed("max")
        let calls = stubSubscriptions(() => sub, {...sub, items: items("prod_plus")})
        expect(await startCheckout((await getFamily(familyId))!, owner, "plus")).toEqual({change: {dueNow: 0, currency: "EUR"}})
        await startCheckout((await getFamily(familyId))!, owner, "plus", 0)
        expect(calls.map(([name]) => name)).toEqual(["update"])
        expect(calls[0]![2]).toMatchObject({proration_behavior: "create_prorations"})
        expect(calls[0]![2]).not.toHaveProperty("payment_behavior")
        const trial = await seedSubscribed("plus", {status: "trialing"})
        calls = stubSubscriptions(() => trial.sub, {...trial.sub, items: items("prod_max")})
        await startCheckout((await getFamily(trial.familyId))!, owner, "max", 0)
        expect(calls).toEqual([["update", trial.sub.id, {items: [{id: "si_1", price: "price_max"}], proration_behavior: "none"}]])
    })

    test("a declined upgrade charge is reported and changes nothing", async () => {
        const {sub, familyId} = await seedSubscribed()
        stubSubscriptions(() => sub)
        Object.assign(getStripe().subscriptions, {
            update: async () => {
                throw new Stripe.errors.StripeCardError({type: "card_error", message: "Your card was declined."})
            }
        })
        await expect(startCheckout((await getFamily(familyId))!, owner, "max", 16.5)).rejects.toMatchObject({statusCode: 402})
        expect((await getFamily(familyId))!.plan).toBe("plus")
    })

    test("the same plan, an open payment and a scheduled cancellation are refused", async () => {
        const {sub, familyId} = await seedSubscribed()
        const family = (await getFamily(familyId))!
        const calls = stubSubscriptions(() => sub)
        await expect(startCheckout(family, owner, "plus", 0)).rejects.toMatchObject({statusCode: 409})
        stubSubscriptions(() => ({...sub, status: "past_due"}))
        await expect(startCheckout(family, owner, "max", 0)).rejects.toMatchObject({statusCode: 409})
        stubSubscriptions(() => ({...sub, ...cancelChange}))
        await expect(startCheckout(family, owner, "max", 0)).rejects.toMatchObject({statusCode: 409})
        expect(calls).toEqual([])
    })

    test("the portal opens for the family's customer", async () => {
        const {sub, familyId} = await seedSubscribed()
        const calls: unknown[][] = []
        Object.assign(getStripe().billingPortal.sessions, {create: async (...args: unknown[]) => (calls.push(args), {url: "https://billing.stripe.com/p/session/1"})})
        expect(await createPortalSession((await getFamily(familyId))!)).toBe("https://billing.stripe.com/p/session/1")
        expect(calls).toEqual([[{customer: sub.customer, return_url: `${getSettings().app.url}/dashboard/family`}]])
    })
})

describe("downgrade to Free", () => {
    test("schedules the cancellation at the period end and can be undone", async () => {
        const {sub, familyId} = await seedSubscribed()
        let calls = stubSubscriptions(() => sub, {...sub, ...cancelChange})
        await scheduleDowngrade((await getFamily(familyId))!)
        expect(calls[0]).toEqual(["update", sub.id, {cancel_at_period_end: true}])
        let family = (await getFamily(familyId))!
        expect(family.stripeSubscriptionStatus).toBe("scheduled_cancel")
        expect(effectivePlan(family)).toBe("plus")
        await expect(scheduleDowngrade(family)).rejects.toMatchObject({statusCode: 409})

        calls = stubSubscriptions(() => ({...sub, ...cancelChange}), sub)
        await reactivateSubscription(family)
        expect(calls[0]).toEqual(["update", sub.id, {cancel_at_period_end: false}])
        family = (await getFamily(familyId))!
        expect(family.stripeSubscriptionStatus).toBe("active")
        await expect(reactivateSubscription(family)).rejects.toMatchObject({statusCode: 409})
    })
})

describe("handleWebhook", () => {
    test("rejects an invalid or outdated signature", async () => {
        const body = webhookBody("evt_bad", "customer.subscription.updated", {id: "sub_bad"})
        for (const signature of ["bad-signature", "t=1,v1=00", sign(body, Math.floor(Date.now() / 1000) - 600)]) {
            await expect(handleWebhook(body, signature)).rejects.toMatchObject({statusCode: 400})
        }
    })

    test("applies the current subscription exactly once, whatever the event carries", async () => {
        const familyId = await seedFamily()
        const sub = subscription({metadata: {familyId}}, "prod_max")
        stubSubscriptions(() => sub)
        const body = webhookBody("evt_once", "customer.subscription.created", {id: sub.id, status: "incomplete"})
        await handleWebhook(body, sign(body))
        expect((await getFamily(familyId))!.plan).toBe("max")
        await updateFamily(familyId, {plan: "free", updatedAt: new Date()})
        await handleWebhook(body, sign(body))
        expect((await getFamily(familyId))!.plan).toBe("free")
    })

    test("a failed event is processed again on redelivery", async () => {
        const familyId = await seedFamily()
        const sub = subscription({metadata: {familyId}})
        let failures = 1
        stubSubscriptions(() => {
            if (failures-- > 0) {
                throw new Error("Stripe is down")
            }
            return sub
        })
        const body = webhookBody("evt_retry", "checkout.session.completed", {id: "cs_1", mode: "subscription", subscription: sub.id})
        await expect(handleWebhook(body, sign(body))).rejects.toThrow("Stripe is down")
        await handleWebhook(body, sign(body))
        expect((await getFamily(familyId))!.plan).toBe("plus")
    })
})

test("events without a subscription are acknowledged and ignored", async () => {
    const body = webhookBody("evt_other", "invoice.paid", {id: "in_1"})
    await handleWebhook(body, sign(body))
})
