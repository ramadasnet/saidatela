// Resolve plan limits for a family and enforce them before creating children, devices and schedules.
import {isPlanAtLeast} from "~~/shared/plans"
import type {PlanLimits} from "~~/shared/types/api"
import type {FamilyDocument, PlanId} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {clearSchedules, countChildren, countDevices, listActiveDeviceChildIds, listChildIds, listChildrenWithSchedules, listDeviceIds} from "../../data/records"
import logger from "../../utils/logger"
import {getSettings, type PlanSettings} from "../../utils/settings"
import {deleteChildRecords, deleteDeviceRecords} from "../children/remove"
import {enqueueForChild} from "../devices/commands"

// Subscription statuses that keep a paid plan active.
const activeStatuses = new Set(["active", "trialing", "past_due"])

// Plan granted to every family by the free promo while it runs, otherwise null.
export function promoPlan(now = new Date()): PlanId | null {
    const {plan, endsAt} = getSettings().promo
    return endsAt && now.getTime() < Date.parse(endsAt) ? plan : null
}

// Paid plan: paid plans require an active Stripe subscription.
export function paidPlan(family: Pick<FamilyDocument, "plan" | "stripeSubscriptionStatus">): PlanId {
    return family.stripeSubscriptionStatus && activeStatuses.has(family.stripeSubscriptionStatus) ? family.plan : "free"
}

// Effective plan: the paid plan, raised to the promo plan while the promo runs.
export function effectivePlan(family: Pick<FamilyDocument, "plan" | "stripeSubscriptionStatus">, now = new Date()): PlanId {
    const paid = paidPlan(family)
    const promo = promoPlan(now)
    return promo && !isPlanAtLeast(paid, promo) ? promo : paid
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
export async function assertCanAddChild(family: Doc<FamilyDocument>): Promise<void> {
    const limits = planLimits(family)
    const count = await countChildren(family._id)
    if (count >= limits.children) {
        throw createError({statusCode: 403, statusMessage: `Your ${limits.name} plan allows ${limits.children} child${limits.children === 1 ? "" : "ren"}. Upgrade to add more.`})
    }
}

// Fail when the child already has as many devices as the plan allows.
export async function assertCanAddDevice(family: Doc<FamilyDocument>, childId: string): Promise<void> {
    const limits = planLimits(family)
    const count = await countDevices(family._id, childId)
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

// Whether the plan covers a device: the first `devicesPerChild` paired devices of each of the first
// `children` children, earliest created first. Devices outside it keep pairing but enforce nothing.
export async function isDeviceEntitled(family: Doc<FamilyDocument>, deviceId: string): Promise<boolean> {
    const limits = planLimits(family)
    const children = (await listChildIds(family._id)).slice(0, limits.children)
    const devices = await listActiveDeviceChildIds(family._id, children)
    const device = devices.find((entry) => entry.id === deviceId)
    return !!device && devices.filter((entry) => entry.childId === device.childId).indexOf(device) < limits.devicesPerChild
}

// How many active devices the plan does not cover, ranked exactly like isDeviceEntitled: first
// `children` children, first `devicesPerChild` devices of each, earliest created first.
export async function countUnprotectedDevices(family: Doc<FamilyDocument>): Promise<number> {
    const limits = planLimits(family)
    const childIds = await listChildIds(family._id)
    const covered = new Set(childIds.slice(0, limits.children))
    const positions = new Map<string, number>()
    let count = 0
    for (const device of await listActiveDeviceChildIds(family._id, childIds)) {
        const position = positions.get(device.childId) ?? 0
        positions.set(device.childId, position + 1)
        if (!covered.has(device.childId) || position >= limits.devicesPerChild) {
            count++
        }
    }
    return count
}

// Re-check a just-created child against the plan limit and roll back the excess so the plan limit
// holds even under a race. Earliest created wins. Every row outside the retained set is removed
// (not just this one): a concurrent create with an earlier createdAt can otherwise displace this
// child from the kept set and succeed without being deleted.
export async function enforceChildLimit(family: Doc<FamilyDocument>, childId: string): Promise<void> {
    const limits = planLimits(family)
    const all = await listChildIds(family._id)
    for (const id of all.slice(limits.children)) {
        await deleteChildRecords(id)
    }
    if (!all.slice(0, limits.children).some((id) => id === childId)) {
        throw createError({statusCode: 403, statusMessage: `Your ${limits.name} plan allows ${limits.children} child${limits.children === 1 ? "" : "ren"}. Upgrade to add more.`})
    }
}

// Same race guard as enforceChildLimit, for the devices-per-child limit.
export async function enforceDeviceLimit(family: Doc<FamilyDocument>, childId: string, deviceId: string): Promise<void> {
    const limits = planLimits(family)
    const all = await listDeviceIds(family._id, childId)
    for (const id of all.slice(limits.devicesPerChild)) {
        await deleteDeviceRecords(id)
    }
    if (!all.slice(0, limits.devicesPerChild).some((id) => id === deviceId)) {
        throw createError({statusCode: 403, statusMessage: `Your ${limits.name} plan allows ${limits.devicesPerChild} device${limits.devicesPerChild === 1 ? "" : "s"} per child. Upgrade to add more.`})
    }
}

// Prune stored custom schedules the effective plan no longer entitles (for example after a
// downgrade or an ended subscription) and sync the child's devices. Returns the pruned child ids.
export async function pruneCustomSchedules(family: Doc<FamilyDocument>): Promise<string[]> {
    if (planLimits(family).customSchedules) {
        return []
    }
    const children = await listChildrenWithSchedules(family._id)
    if (!children.length) {
        return []
    }
    await clearSchedules(family._id, new Date())
    await Promise.all(children.map((childId) => enqueueForChild(childId, "sync")))
    logger.info("Entitlement.pruneSchedules", `Family ${family._id}`, `${children.length} children updated`)
    return children
}
