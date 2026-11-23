// Plan resolution from the Creem subscription status and schedule entitlement enforcement.
import {describe, expect, test} from "bun:test"

// Entitlement errors go through Nitro's auto-imported createError; stub it for the unit tests.
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const {assertCustomSchedules, effectivePlan, planLimits, schedulesForPlan, signupPromo} = await import("../server/domain/family/entitlement")
const {getSettings} = await import("../server/utils/settings")

describe("free promo", () => {
    test("lifts a family's lower plan until its stored promoEndsAt, then requires a subscription", () => {
        const promoEndsAt = new Date("2027-01-31T23:59:59+01:00")
        const during = new Date("2027-01-31T22:00:00Z")
        const after = new Date("2027-01-31T23:00:00Z")
        expect(effectivePlan({plan: "free", promoEndsAt}, during)).toBe("max")
        expect(effectivePlan({plan: "plus", creemSubscriptionStatus: "canceled", promoEndsAt}, during)).toBe("max")
        expect(effectivePlan({plan: "max", creemSubscriptionStatus: "active", promoEndsAt}, during)).toBe("max")
        // Families without a stored promoEndsAt (registered after billing was configured) stay on Free.
        expect(effectivePlan({plan: "free"}, during)).toBe("free")
        expect(effectivePlan({plan: "free", promoEndsAt}, after)).toBe("free")
        expect(effectivePlan({plan: "plus", creemSubscriptionStatus: "canceled", promoEndsAt}, after)).toBe("free")
        expect(effectivePlan({plan: "plus", creemSubscriptionStatus: "active", promoEndsAt}, after)).toBe("plus")
    })

    test("signupPromo is granted only while billing is unconfigured and before promo.endsAt", () => {
        const settings = getSettings()
        const prevEndsAt = settings.promo.endsAt
        const prevKey = settings.creem.apiKey
        const prevProduct = settings.plans.max.creemProductId
        try {
            settings.promo.endsAt = "2027-01-31T23:59:59+01:00"
            settings.creem.apiKey = ""
            settings.plans.max.creemProductId = ""
            const during = new Date("2027-01-31T22:00:00Z")
            const after = new Date("2027-01-31T23:00:00Z")
            expect(signupPromo(during)).toEqual({plan: "max", endsAt: "2027-01-31T23:59:59+01:00"})
            expect(signupPromo(after)).toBeNull()
            // Once Creem credentials are configured, new registrations no longer get the free promo.
            settings.creem.apiKey = "creem_test_key"
            settings.plans.max.creemProductId = "prod_max"
            expect(signupPromo(during)).toBeNull()
        } finally {
            settings.promo.endsAt = prevEndsAt
            settings.creem.apiKey = prevKey
            settings.plans.max.creemProductId = prevProduct
        }
    })
})

describe("effectivePlan", () => {
    test("automatic location is included only on Plus and Max", () => {
        expect(planLimits({plan: "free"}).autoLocation).toBe(false)
        expect(planLimits({plan: "plus", creemSubscriptionStatus: "active"}).autoLocation).toBe(true)
        expect(planLimits({plan: "max", creemSubscriptionStatus: "active"}).autoLocation).toBe(true)
        expect(planLimits({plan: "plus", creemSubscriptionStatus: "canceled"}).autoLocation).toBe(false)
    })
    test("paid plans need an active subscription", () => {
        expect(effectivePlan({plan: "plus", creemSubscriptionStatus: "active"})).toBe("plus")
        expect(effectivePlan({plan: "max", creemSubscriptionStatus: "trialing"})).toBe("max")
        expect(effectivePlan({plan: "max", creemSubscriptionStatus: "past_due"})).toBe("max")
        expect(effectivePlan({plan: "max", creemSubscriptionStatus: "scheduled_cancel"})).toBe("max")
        expect(effectivePlan({plan: "max", creemSubscriptionStatus: "canceled"})).toBe("free")
        expect(effectivePlan({plan: "max", creemSubscriptionStatus: "expired"})).toBe("free")
        expect(effectivePlan({plan: "max", creemSubscriptionStatus: "paused"})).toBe("free")
        expect(effectivePlan({plan: "plus"})).toBe("free")
        expect(effectivePlan({plan: "free"})).toBe("free")
    })

    test("limits follow the settings", () => {
        expect(planLimits({plan: "free"})).toMatchObject({parents: 1, children: 1, devicesPerChild: 1, customSchedules: false})
        expect(planLimits({plan: "plus", creemSubscriptionStatus: "active"})).toMatchObject({parents: 2, children: 2, devicesPerChild: 2, customSchedules: true, priceEur: 39})
        expect(planLimits({plan: "max", creemSubscriptionStatus: "active"})).toMatchObject({parents: 3, children: 10, devicesPerChild: 10, priceEur: 59})
    })
})

describe("custom schedules", () => {
    const schedules = [
        {id: "sch_1", name: "Homework"},
        {id: "sch_2", name: "Night"}
    ]

    test("a downgrade drops stored schedules from enforcement", () => {
        expect(schedulesForPlan({plan: "free"}, schedules)).toEqual([])
        // An ended subscription downgrades the effective plan too.
        expect(schedulesForPlan({plan: "plus", creemSubscriptionStatus: "canceled"}, schedules)).toEqual([])
        expect(schedulesForPlan({plan: "max", creemSubscriptionStatus: "expired"}, schedules)).toEqual([])
    })

    test("entitled plans keep their schedules", () => {
        expect(schedulesForPlan({plan: "plus", creemSubscriptionStatus: "active"}, schedules)).toEqual(schedules)
        expect(schedulesForPlan({plan: "max", creemSubscriptionStatus: "active"}, schedules)).toEqual(schedules)
    })

    test("saving schedules without entitlement is rejected", () => {
        let error: {statusCode?: number; statusMessage?: string} | undefined
        try {
            assertCustomSchedules({plan: "free"}, schedules.length)
        } catch (thrown) {
            error = thrown as {statusCode?: number; statusMessage?: string}
        }
        expect(error?.statusCode).toBe(403)
        expect(error?.statusMessage).toMatch(/custom schedules/i)
        expect(() => assertCustomSchedules({plan: "plus", creemSubscriptionStatus: "active"}, schedules.length)).not.toThrow()
        expect(() => assertCustomSchedules({plan: "free"}, 0)).not.toThrow()
    })
})
