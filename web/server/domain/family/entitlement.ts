// Resolve plan limits for a family and enforce them before creating children, devices and schedules.
import type {ObjectId} from "mongodb"
import type {PlanLimits} from "~~/shared/types/api"
import type {FamilyDocument, PlanId} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import logger from "../../utils/logger"
import {getSettings, type PlanSettings} from "../../utils/settings"
import {enqueueForChild} from "../devices/commands"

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

// Schedules a plan may keep: an effective plan without custom schedules enforces none, whatever is
// still stored on the child. Pure, so device state building can enforce it deterministically.
export function schedulesForPlan<T>(family: Pick<FamilyDocument, "plan" | "stripeSubscriptionStatus">, schedules: T[]): T[] {
    return planLimits(family).customSchedules ? schedules : []
}

// Re-check a just-created child against the plan limit and roll it back when a concurrent create
// pushed the family over the limit. Earliest created wins, so exactly the excess children are
// removed instead of racing callers all deleting each other's inserts.
export async function enforceChildLimit(family: FamilyDocument & {_id: ObjectId}, childId: ObjectId): Promise<void> {
    const limits = planLimits(family)
    const db = await collections()
    const keep = await db.children.find({familyId: family._id}).sort({createdAt: 1, _id: 1}).project<{_id: ObjectId}>({_id: 1}).limit(limits.children).toArray()
    if (keep.some((doc) => doc._id.equals(childId))) {
        return
    }
    await db.children.deleteOne({_id: childId})
    throw createError({statusCode: 403, statusMessage: `Your ${limits.name} plan allows ${limits.children} child${limits.children === 1 ? "" : "ren"}. Upgrade to add more.`})
}

// Same race guard as enforceChildLimit, for the devices-per-child limit.
export async function enforceDeviceLimit(family: FamilyDocument & {_id: ObjectId}, childId: ObjectId, deviceId: ObjectId): Promise<void> {
    const limits = planLimits(family)
    const db = await collections()
    const keep = await db.devices.find({familyId: family._id, childId}).sort({createdAt: 1, _id: 1}).project<{_id: ObjectId}>({_id: 1}).limit(limits.devicesPerChild).toArray()
    if (keep.some((doc) => doc._id.equals(deviceId))) {
        return
    }
    await db.devices.deleteOne({_id: deviceId})
    throw createError({statusCode: 403, statusMessage: `Your ${limits.name} plan allows ${limits.devicesPerChild} device${limits.devicesPerChild === 1 ? "" : "s"} per child. Upgrade to add more.`})
}

// Prune stored custom schedules the effective plan no longer entitles (for example after a
// downgrade or an ended subscription) and sync the child's devices. Returns the pruned child ids.
export async function pruneCustomSchedules(family: FamilyDocument & {_id: ObjectId}): Promise<ObjectId[]> {
    if (planLimits(family).customSchedules) {
        return []
    }
    const db = await collections()
    const children = await db.children
        .find({familyId: family._id, "config.schedules.0": {$exists: true}})
        .project<{_id: ObjectId}>({_id: 1})
        .toArray()
    if (!children.length) {
        return []
    }
    const now = new Date()
    await db.children.updateMany({familyId: family._id}, {$set: {"config.schedules": [], updatedAt: now}})
    await Promise.all(children.map((child) => enqueueForChild(child._id, "sync")))
    logger.info("Entitlement.pruneSchedules", `Family ${family._id.toHexString()}`, `${children.length} children updated`)
    return children.map((child) => child._id)
}
