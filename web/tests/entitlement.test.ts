// Plan resolution from the Creem subscription status and schedule entitlement enforcement.
import {describe, expect, test} from "bun:test"

// Entitlement errors go through Nitro's auto-imported createError; stub it for the unit tests.
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const {assertCustomSchedules, effectivePlan, planLimits, schedulesForPlan} = await import("../server/domain/family/entitlement")
const {getSettings} = await import("../server/utils/settings")

// The free promo would lift every plan, so these tests run with it switched off unless they set it.
getSettings().promo.endsAt = ""

describe("free promo", () => {
    test("lifts lower plans until it ends, then requires a subscription", () => {
        getSettings().promo.endsAt = "2027-01-02T23:59:59+01:00"
        const during = new Date("2027-01-02T22:00:00Z")
        const after = new Date("2027-01-02T23:00:00Z")
        expect(effectivePlan({plan: "free"}, during)).toBe("plus")
        expect(effectivePlan({plan: "plus", creemSubscriptionStatus: "canceled"}, during)).toBe("plus")
        expect(effectivePlan({plan: "max", creemSubscriptionStatus: "active"}, during)).toBe("max")
        expect(effectivePlan({plan: "free"}, after)).toBe("free")
        expect(effectivePlan({plan: "plus", creemSubscriptionStatus: "canceled"}, after)).toBe("free")
        expect(effectivePlan({plan: "plus", creemSubscriptionStatus: "active"}, after)).toBe("plus")
        getSettings().promo.endsAt = ""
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
