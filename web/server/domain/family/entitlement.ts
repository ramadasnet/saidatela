// Resolve plan limits for a family and enforce them before creating children, devices and schedules.
import type {ObjectId} from "mongodb"
import type {PlanLimits} from "~~/shared/types/api"
import type {FamilyDocument, PlanId} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import {getSettings, type PlanSettings} from "../../utils/settings"

// Subscription statuses that keep a paid plan active.
const activeStatuses = new Set(["active", "trialing", "past_due"])

// Effective plan: paid plans require an active Stripe subscription.
export function effectivePlan(family: Pick<FamilyDocument, "plan" | "stripeSubscriptionStatus">): PlanId {
    if (family.plan === "free") {
        return "free"
    }
    return !family.stripeSubscriptionStatus || activeStatuses.has(family.stripeSubscriptionStatus) ? family.plan : "free"
}

// Plan settings for a family.
export function planSettings(family: Pick<FamilyDocument, "plan" | "stripeSubscriptionStatus">): PlanSettings {
    return getSettings().plans[effectivePlan(family)]
}

// Public limits payload for a family.
export function planLimits(family: Pick<FamilyDocument, "plan" | "stripeSubscriptionStatus">): PlanLimits {
    const plan = planSettings(family)
    return {name: plan.name, parents: plan.parents, children: plan.children, devicesPerChild: plan.devicesPerChild, customSchedules: plan.customSchedules, priceEur: plan.priceEur}
}

// Fail when the family already has as many children as the plan allows.
export async function assertCanAddChild(family: FamilyDocument & {_id: ObjectId}): Promise<void> {
    const limits = planLimits(family)
    const db = await collections()
    const count = await db.children.countDocuments({familyId: family._id})
    if (count >= limits.children) {
        throw createError({statusCode: 403, statusMessage: `Your ${limits.name} plan allows ${limits.children} child${limits.children === 1 ? "" : "ren"}. Upgrade to add more.`})
    }
}

// Fail when the child already has as many devices as the plan allows.
export async function assertCanAddDevice(family: FamilyDocument & {_id: ObjectId}, childId: ObjectId): Promise<void> {
    const limits = planLimits(family)
    const db = await collections()
    const count = await db.devices.countDocuments({familyId: family._id, childId})
    if (count >= limits.devicesPerChild) {
        throw createError({statusCode: 403, statusMessage: `Your ${limits.name} plan allows ${limits.devicesPerChild} device${limits.devicesPerChild === 1 ? "" : "s"} per child. Upgrade to add more.`})
    }
}

// Fail when the plan does not include custom schedules.
export function assertCustomSchedules(family: Pick<FamilyDocument, "plan" | "stripeSubscriptionStatus">, scheduleCount: number): void {
    if (scheduleCount > 0 && !planLimits(family).customSchedules) {
        throw createError({statusCode: 403, statusMessage: "Custom schedules require the Plus or Max plan"})
    }
}
