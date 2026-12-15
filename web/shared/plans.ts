// Plan helpers shared by the dashboard and the server.
import type {MessageKey, MessageParams} from "./i18n"
import type {PlanId} from "./types/domain"

export const planIds: PlanId[] = ["free", "plus", "max"]

// Subscription statuses that keep a paid plan active. scheduled_cancel still grants the plan until the period ends.
export const activeSubscriptionStatuses = ["active", "trialing", "past_due", "scheduled_cancel"] as const

// What a plan allows, translated with `t`, used by the pricing page. `included` is false for the
// features the plan lacks.
export function planFeatureList(
    limits: {parents: number; children: number; devicesPerChild: number; customSchedules: boolean; locationSchedules: boolean; autoLocation: boolean; aiAdvice: boolean; mcp: boolean},
    t: (key: MessageKey, params?: MessageParams) => string
): {text: string; included: boolean}[] {
    return [
        {text: t("site.plans.parents", {count: limits.parents}), included: true},
        {text: t("site.plans.children", {count: limits.children}), included: true},
        {text: t("site.plans.devices", {count: limits.devicesPerChild}), included: true},
        {text: t(limits.customSchedules ? "site.plans.customSchedules" : "site.plans.noCustomSchedules"), included: limits.customSchedules},
        {text: t(limits.mcp ? "site.plans.mcp" : "site.plans.noMcp"), included: limits.mcp},
        {text: t("site.plans.crossPlatform"), included: true},
        {text: t("site.plans.core"), included: true},
        {text: t("site.plans.location"), included: true},
        {text: t("site.plans.autoLocation"), included: limits.autoLocation},
        {text: t("site.plans.locationSchedules"), included: limits.locationSchedules},
        {text: t("site.plans.aiAdvice"), included: limits.aiAdvice}
    ]
}

// Whether a plan upgrade is required to move from `current` to the plan that satisfies `required`.
export function isPlanAtLeast(current: PlanId, required: PlanId): boolean {
    return planIds.indexOf(current) >= planIds.indexOf(required)
}
