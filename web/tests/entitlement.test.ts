// Plan resolution from the Stripe subscription status.
import {describe, expect, test} from "bun:test"
import {effectivePlan, planLimits} from "../server/domain/family/entitlement"

describe("effectivePlan", () => {
    test("paid plans need an active subscription", () => {
        expect(effectivePlan({plan: "plus", stripeSubscriptionStatus: "active"})).toBe("plus")
        expect(effectivePlan({plan: "max", stripeSubscriptionStatus: "trialing"})).toBe("max")
        expect(effectivePlan({plan: "max", stripeSubscriptionStatus: "past_due"})).toBe("max")
        expect(effectivePlan({plan: "max", stripeSubscriptionStatus: "canceled"})).toBe("free")
        expect(effectivePlan({plan: "free"})).toBe("free")
    })

    test("limits follow the settings", () => {
        expect(planLimits({plan: "free"})).toMatchObject({parents: 1, children: 1, devicesPerChild: 1, customSchedules: false})
        expect(planLimits({plan: "plus", stripeSubscriptionStatus: "active"})).toMatchObject({parents: 2, children: 2, devicesPerChild: 2, customSchedules: true, priceEur: 39})
        expect(planLimits({plan: "max", stripeSubscriptionStatus: "active"})).toMatchObject({parents: 3, children: 5, devicesPerChild: 5, priceEur: 69})
    })
})
