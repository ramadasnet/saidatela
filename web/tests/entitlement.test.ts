// Plan resolution from the Stripe subscription status and schedule entitlement enforcement.
import {describe, expect, test} from "bun:test"

// Entitlement errors go through Nitro's auto-imported createError; stub it for the unit tests.
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const {assertCustomSchedules, assertTimelineRetention, effectivePlan, effectiveTimelineRetentionDays, planLimits, schedulesForPlan, signupPromo} = await import("../server/domain/family/entitlement")
const {getSettings} = await import("../server/utils/settings")

describe("free promo", () => {
    test("lifts a family's lower plan until its stored promoEndsAt, then requires a subscription", () => {
        const promoEndsAt = new Date("2027-01-31T23:59:59+01:00")
        const during = new Date("2027-01-31T22:00:00Z")
        const after = new Date("2027-01-31T23:00:00Z")
        expect(effectivePlan({plan: "free", promoEndsAt}, during)).toBe("max")
        expect(effectivePlan({plan: "plus", stripeSubscriptionStatus: "canceled", promoEndsAt}, during)).toBe("max")
        expect(effectivePlan({plan: "max", stripeSubscriptionStatus: "active", promoEndsAt}, during)).toBe("max")
        // Families without a stored promoEndsAt (registered after billing was configured) stay on Free.
        expect(effectivePlan({plan: "free"}, during)).toBe("free")
        expect(effectivePlan({plan: "free", promoEndsAt}, after)).toBe("free")
        expect(effectivePlan({plan: "plus", stripeSubscriptionStatus: "canceled", promoEndsAt}, after)).toBe("free")
        expect(effectivePlan({plan: "plus", stripeSubscriptionStatus: "active", promoEndsAt}, after)).toBe("plus")
    })

    test("signupPromo is granted only while billing is unconfigured and before promo.endsAt", () => {
        const settings = getSettings()
        const prevEndsAt = settings.promo.endsAt
        const prevStripe = {...settings.stripe}
        const prevMax = {...settings.plans.max}
        try {
            settings.promo.endsAt = "2027-01-31T23:59:59+01:00"
            settings.stripe.secretKey = ""
            settings.plans.max.stripe.productId = ""
            const during = new Date("2027-01-31T22:00:00Z")
            const after = new Date("2027-01-31T23:00:00Z")
            expect(signupPromo(during)).toEqual({plan: "max", endsAt: "2027-01-31T23:59:59+01:00"})
            expect(signupPromo(after)).toBeNull()
            // Once Stripe credentials are configured, new registrations no longer get the free promo.
            settings.stripe.secretKey = "sk_test_key"
            settings.stripe.webhookSecret = "whsec_test"
            settings.plans.max.stripe.productId = "prod_max"
            settings.plans.max.stripe.priceId = "price_max"
            expect(signupPromo(during)).toBeNull()
        } finally {
            settings.promo.endsAt = prevEndsAt
            Object.assign(settings.stripe, prevStripe)
            Object.assign(settings.plans.max, prevMax)
        }
    })
})

describe("effectivePlan", () => {
    test("automatic location is included only on Plus and Max", () => {
        expect(planLimits({plan: "free"}).autoLocation).toBe(false)
        expect(planLimits({plan: "plus", stripeSubscriptionStatus: "active"}).autoLocation).toBe(true)
        expect(planLimits({plan: "max", stripeSubscriptionStatus: "active"}).autoLocation).toBe(true)
        expect(planLimits({plan: "plus", stripeSubscriptionStatus: "canceled"}).autoLocation).toBe(false)
    })
    test("paid plans need an active subscription", () => {
        expect(effectivePlan({plan: "plus", stripeSubscriptionStatus: "active"})).toBe("plus")
        expect(effectivePlan({plan: "max", stripeSubscriptionStatus: "trialing"})).toBe("max")
        expect(effectivePlan({plan: "max", stripeSubscriptionStatus: "past_due"})).toBe("max")
        expect(effectivePlan({plan: "max", stripeSubscriptionStatus: "scheduled_cancel"})).toBe("max")
        expect(effectivePlan({plan: "max", stripeSubscriptionStatus: "canceled"})).toBe("free")
        expect(effectivePlan({plan: "max", stripeSubscriptionStatus: "expired"})).toBe("free")
        expect(effectivePlan({plan: "max", stripeSubscriptionStatus: "paused"})).toBe("free")
        expect(effectivePlan({plan: "plus"})).toBe("free")
        expect(effectivePlan({plan: "free"})).toBe("free")
    })

    test("limits follow the settings", () => {
        expect(planLimits({plan: "free"})).toMatchObject({parents: 1, children: 1, devicesPerChild: 1, customSchedules: false, timelineRetentionDays: 90})
        expect(planLimits({plan: "plus", stripeSubscriptionStatus: "active"})).toMatchObject({parents: 2, children: 2, devicesPerChild: 2, customSchedules: true, timelineRetentionDays: 90, priceEur: 39})
        expect(planLimits({plan: "max", stripeSubscriptionStatus: "active"})).toMatchObject({parents: 3, children: 10, devicesPerChild: 10, timelineRetentionDays: 180, priceEur: 59})
    })
})

describe("timeline retention", () => {
    test("defaults to 90 days and caps 180 days to 90 when the family is not on Max", () => {
        const promoEndsAt = new Date("2027-01-31T23:59:59+01:00")
        const during = new Date("2027-01-31T22:00:00Z")
        const after = new Date("2027-01-31T23:00:00Z")
        expect(effectiveTimelineRetentionDays({plan: "free"})).toBe(90)
        expect(effectiveTimelineRetentionDays({plan: "free", timelineRetentionDays: 14})).toBe(14)
        expect(effectiveTimelineRetentionDays({plan: "plus", stripeSubscriptionStatus: "active", timelineRetentionDays: 180})).toBe(90)
        expect(effectiveTimelineRetentionDays({plan: "max", stripeSubscriptionStatus: "active", timelineRetentionDays: 180})).toBe(180)
        expect(effectiveTimelineRetentionDays({plan: "max", stripeSubscriptionStatus: "canceled", timelineRetentionDays: 180})).toBe(90)
        expect(effectiveTimelineRetentionDays({plan: "free", promoEndsAt, timelineRetentionDays: 180}, during)).toBe(180)
        expect(effectiveTimelineRetentionDays({plan: "free", promoEndsAt, timelineRetentionDays: 180}, after)).toBe(90)
    })

    test("saving 6-month retention without Max is rejected", () => {
        expect(() => assertTimelineRetention({plan: "free"}, 90)).not.toThrow()
        expect(() => assertTimelineRetention({plan: "plus", stripeSubscriptionStatus: "active"}, 90)).not.toThrow()
        expect(() => assertTimelineRetention({plan: "max", stripeSubscriptionStatus: "active"}, 180)).not.toThrow()
        let error: {statusCode?: number; statusMessage?: string} | undefined
        try {
            assertTimelineRetention({plan: "plus", stripeSubscriptionStatus: "active"}, 180)
        } catch (thrown) {
            error = thrown as {statusCode?: number; statusMessage?: string}
        }
        expect(error?.statusCode).toBe(403)
        expect(error?.statusMessage).toMatch(/max/i)
    })

    test("caps plan and effective retention by global devices.retention.eventsDays", () => {
        const settings = getSettings()
        const prevEventsDays = settings.devices.retention.eventsDays
        try {
            settings.devices.retention.eventsDays = 90
            expect(planLimits({plan: "max", stripeSubscriptionStatus: "active"}).timelineRetentionDays).toBe(90)
            expect(effectiveTimelineRetentionDays({plan: "max", stripeSubscriptionStatus: "active", timelineRetentionDays: 180})).toBe(90)
            expect(() => assertTimelineRetention({plan: "max", stripeSubscriptionStatus: "active"}, 180)).toThrow()
        } finally {
            settings.devices.retention.eventsDays = prevEventsDays
        }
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
        expect(schedulesForPlan({plan: "plus", stripeSubscriptionStatus: "canceled"}, schedules)).toEqual([])
        expect(schedulesForPlan({plan: "max", stripeSubscriptionStatus: "expired"}, schedules)).toEqual([])
    })

    test("entitled plans keep their schedules", () => {
        expect(schedulesForPlan({plan: "plus", stripeSubscriptionStatus: "active"}, schedules)).toEqual(schedules)
        expect(schedulesForPlan({plan: "max", stripeSubscriptionStatus: "active"}, schedules)).toEqual(schedules)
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
        expect(() => assertCustomSchedules({plan: "plus", stripeSubscriptionStatus: "active"}, schedules.length)).not.toThrow()
        expect(() => assertCustomSchedules({plan: "free"}, 0)).not.toThrow()
    })
})
