// Plan resolution from the Paddle subscription status and schedule entitlement enforcement.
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
        expect(effectivePlan({plan: "plus", paddleSubscriptionStatus: "canceled", promoEndsAt}, during)).toBe("max")
        expect(effectivePlan({plan: "max", paddleSubscriptionStatus: "active", promoEndsAt}, during)).toBe("max")
        // Families without a stored promoEndsAt (registered after billing was configured) stay on Free.
        expect(effectivePlan({plan: "free"}, during)).toBe("free")
        expect(effectivePlan({plan: "free", promoEndsAt}, after)).toBe("free")
        expect(effectivePlan({plan: "plus", paddleSubscriptionStatus: "canceled", promoEndsAt}, after)).toBe("free")
        expect(effectivePlan({plan: "plus", paddleSubscriptionStatus: "active", promoEndsAt}, after)).toBe("plus")
    })

    test("signupPromo is granted only while billing is unconfigured and before promo.endsAt", () => {
        const settings = getSettings()
        const prevEndsAt = settings.promo.endsAt
        const prevPaddle = {...settings.paddle}
        const prevMax = {...settings.plans.max}
        try {
            settings.promo.endsAt = "2027-01-31T23:59:59+01:00"
            settings.paddle.apiKey = ""
            settings.plans.max.paddle.productId = ""
            const during = new Date("2027-01-31T22:00:00Z")
            const after = new Date("2027-01-31T23:00:00Z")
            expect(signupPromo(during)).toEqual({plan: "max", endsAt: "2027-01-31T23:59:59+01:00"})
            expect(signupPromo(after)).toBeNull()
            // Once Paddle credentials are configured, new registrations no longer get the free promo.
            settings.paddle.apiKey = "pdl_test_key"
            settings.paddle.clientToken = "test_token"
            settings.paddle.webhookSecret = "pdl_ntfset_test"
            settings.plans.max.paddle.productId = "pro_max"
            settings.plans.max.paddle.priceId = "pri_max"
            expect(signupPromo(during)).toBeNull()
        } finally {
            settings.promo.endsAt = prevEndsAt
            Object.assign(settings.paddle, prevPaddle)
            Object.assign(settings.plans.max, prevMax)
        }
    })
})

describe("effectivePlan", () => {
    test("automatic location is included only on Plus and Max", () => {
        expect(planLimits({plan: "free"}).autoLocation).toBe(false)
        expect(planLimits({plan: "plus", paddleSubscriptionStatus: "active"}).autoLocation).toBe(true)
        expect(planLimits({plan: "max", paddleSubscriptionStatus: "active"}).autoLocation).toBe(true)
        expect(planLimits({plan: "plus", paddleSubscriptionStatus: "canceled"}).autoLocation).toBe(false)
    })
    test("paid plans need an active subscription", () => {
        expect(effectivePlan({plan: "plus", paddleSubscriptionStatus: "active"})).toBe("plus")
        expect(effectivePlan({plan: "max", paddleSubscriptionStatus: "trialing"})).toBe("max")
        expect(effectivePlan({plan: "max", paddleSubscriptionStatus: "past_due"})).toBe("max")
        expect(effectivePlan({plan: "max", paddleSubscriptionStatus: "scheduled_cancel"})).toBe("max")
        expect(effectivePlan({plan: "max", paddleSubscriptionStatus: "canceled"})).toBe("free")
        expect(effectivePlan({plan: "max", paddleSubscriptionStatus: "expired"})).toBe("free")
        expect(effectivePlan({plan: "max", paddleSubscriptionStatus: "paused"})).toBe("free")
        expect(effectivePlan({plan: "plus"})).toBe("free")
        expect(effectivePlan({plan: "free"})).toBe("free")
    })

    test("limits follow the settings", () => {
        expect(planLimits({plan: "free"})).toMatchObject({parents: 1, children: 1, devicesPerChild: 1, customSchedules: false})
        expect(planLimits({plan: "plus", paddleSubscriptionStatus: "active"})).toMatchObject({parents: 2, children: 2, devicesPerChild: 2, customSchedules: true, priceEur: 39})
        expect(planLimits({plan: "max", paddleSubscriptionStatus: "active"})).toMatchObject({parents: 3, children: 10, devicesPerChild: 10, priceEur: 59})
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
        expect(schedulesForPlan({plan: "plus", paddleSubscriptionStatus: "canceled"}, schedules)).toEqual([])
        expect(schedulesForPlan({plan: "max", paddleSubscriptionStatus: "expired"}, schedules)).toEqual([])
    })

    test("entitled plans keep their schedules", () => {
        expect(schedulesForPlan({plan: "plus", paddleSubscriptionStatus: "active"}, schedules)).toEqual(schedules)
        expect(schedulesForPlan({plan: "max", paddleSubscriptionStatus: "active"}, schedules)).toEqual(schedules)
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
        expect(() => assertCustomSchedules({plan: "plus", paddleSubscriptionStatus: "active"}, schedules.length)).not.toThrow()
        expect(() => assertCustomSchedules({plan: "free"}, 0)).not.toThrow()
    })
})
