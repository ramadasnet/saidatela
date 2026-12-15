// Resolve plan limits for a family and enforce them before creating children, devices and schedules.
import {activeSubscriptionStatuses, isPlanAtLeast, planIds} from "~~/shared/plans"
import type {PlanLimits} from "~~/shared/types/api"
import {defaultTimelineRetentionDays, timelineRetentionOptions, type FamilyDocument, type LocationSchedule, type PlanId, type Platform, type TimelineRetentionDays} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {clearSchedulesIfUnentitled, countChildren, countDevices, listActiveDeviceChildIds, listChildIds, listChildrenWithSchedules, listDeviceIds} from "../../data/records"
import logger from "../../utils/logger"
import {getSettings, isBillingConfigured} from "../../utils/settings"
import {deleteChildRecords, deleteDeviceRecords} from "../children/remove"
import {enqueueForChild} from "../devices/commands"
import {localizedError} from "../../utils/i18n"
import {planPriceEur} from "../billing/prices"

export {activeSubscriptionStatuses}
const activeStatuses = new Set<string>(activeSubscriptionStatuses)

type PlanSubject = Pick<FamilyDocument, "plan" | "stripeSubscriptionStatus" | "promoEndsAt">

// Active signup promo offered to new families while billing is not configured, otherwise null.
export function signupPromo(now = new Date()): {plan: Exclude<PlanId, "free">; endsAt: string} | null {
    const {plan, endsAt} = getSettings().promo
    if (!endsAt || isBillingConfigured() || now.getTime() >= Date.parse(endsAt)) {
        return null
    }
    return {plan, endsAt}
}

// Plan granted to a family by its stored free promo while it runs, otherwise null.
export function promoPlan(family: Pick<FamilyDocument, "promoEndsAt">, now = new Date()): PlanId | null {
    return family.promoEndsAt && now.getTime() < family.promoEndsAt.getTime() ? getSettings().promo.plan : null
}

// Whether a Stripe subscription status still grants its paid plan.
export function isActiveSubscriptionStatus(status: string | null | undefined): boolean {
    return Boolean(status && activeStatuses.has(status))
}

// Paid plan: paid plans require an active Stripe subscription.
export function paidPlan(family: Pick<FamilyDocument, "plan" | "stripeSubscriptionStatus">): PlanId {
    return isActiveSubscriptionStatus(family.stripeSubscriptionStatus) ? family.plan : "free"
}

// Effective plan: the paid plan, raised to the family's promo plan while it runs.
export function effectivePlan(family: PlanSubject, now = new Date()): PlanId {
    const paid = paidPlan(family)
    const promo = promoPlan(family, now)
    return promo && !isPlanAtLeast(paid, promo) ? promo : paid
}

// Public limits payload for one plan, with the live Stripe price when it was loaded.
function limitsForPlan(id: PlanId): PlanLimits {
    const settings = getSettings()
    const plan = settings.plans[id]
    return {
        name: plan.name,
        parents: plan.parents,
        children: plan.children,
        devicesPerChild: plan.devicesPerChild,
        customSchedules: plan.customSchedules,
        locationSchedules: plan.locationSchedules,
        autoLocation: plan.autoLocation,
        aiAdvice: plan.aiAdvice,
        mcp: plan.mcp,
        timelineRetentionDays: Math.min(plan.timelineRetentionDays, settings.devices.retention.eventsDays),
        priceEur: planPriceEur(id, plan.priceEur)
    }
}

// Public limits payload for a family.
export function planLimits(family: PlanSubject): PlanLimits {
    return limitsForPlan(effectivePlan(family))
}

// Every plan's public limits, for the pricing page and the dashboard checkout labels.
export function publicPlans(): Record<PlanId, PlanLimits> {
    return Object.fromEntries(planIds.map((id) => [id, limitsForPlan(id)])) as Record<PlanId, PlanLimits>
}

// Fail when the family already has as many children as the plan allows.
export async function assertCanAddChild(family: Doc<FamilyDocument>): Promise<void> {
    const limits = planLimits(family)
    const count = await countChildren(family._id)
    if (count >= limits.children) {
        throw localizedError(403, "server.errors.childLimit", {plan: limits.name, count: limits.children})
    }
}

// Fail when the child already has as many devices as the plan allows.
export async function assertCanAddDevice(family: Doc<FamilyDocument>, childId: string): Promise<void> {
    const limits = planLimits(family)
    const count = await countDevices(family._id, childId)
    if (count >= limits.devicesPerChild) {
        throw localizedError(403, "server.errors.deviceLimit", {plan: limits.name, count: limits.devicesPerChild})
    }
}

// Fail when the plan does not include custom schedules.
export function assertCustomSchedules(family: PlanSubject, scheduleCount: number): void {
    if (scheduleCount > 0 && !planLimits(family).customSchedules) {
        throw localizedError(403, "server.errors.schedulesRequirePlan")
    }
}

// Schedules a plan may keep: an effective plan without custom schedules enforces none, whatever is
// still stored on the child. Pure, so device state building can enforce it deterministically.
export function schedulesForPlan<T>(family: PlanSubject, schedules: T[]): T[] {
    return planLimits(family).customSchedules ? schedules : []
}

// Fail when the plan does not include location schedules.
export function assertLocationSchedules(family: PlanSubject): void {
    if (!planLimits(family).locationSchedules) {
        throw localizedError(403, "server.errors.locationSchedulesRequirePlan")
    }
}

// Location schedules a device enforces: none on other platforms or plans without them.
export function locationSchedulesForDevice(family: PlanSubject, platform: Platform, schedules: LocationSchedule[]): LocationSchedule[] {
    return (platform === "android" || platform === "ios") && planLimits(family).locationSchedules ? schedules : []
}

// Fail when the plan does not include AI advice.
export function assertAiAdvice(family: PlanSubject): void {
    if (!planLimits(family).aiAdvice) {
        throw localizedError(403, "server.errors.aiAdviceRequiresPlan")
    }
}

// Whether the family turned AI advice on and its plan includes it.
export function isAiAdviceActive(family: PlanSubject & Pick<FamilyDocument, "aiAdviceEnabled">): boolean {
    return Boolean(family.aiAdviceEnabled) && planLimits(family).aiAdvice
}

// Effective timeline retention window in days, capped by what the family's effective plan allows.
export function effectiveTimelineRetentionDays(family: PlanSubject & Pick<FamilyDocument, "timelineRetentionDays">, now = new Date()): TimelineRetentionDays {
    const stored = family.timelineRetentionDays ?? defaultTimelineRetentionDays
    const max = limitsForPlan(effectivePlan(family, now)).timelineRetentionDays
    if (stored <= max) {
        return stored
    }
    return timelineRetentionOptions.find((days) => days <= max) ?? timelineRetentionOptions.at(-1)!
}

// Fail when the family's effective plan does not allow the chosen timeline retention window.
export function assertTimelineRetention(family: PlanSubject, days: TimelineRetentionDays): void {
    if (days > planLimits(family).timelineRetentionDays) {
        throw localizedError(403, "server.errors.timelineRetentionRequiresPlan")
    }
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

// Ids of the active devices the plan covers, ranked exactly like isDeviceEntitled.
export async function entitledDeviceIds(family: Doc<FamilyDocument>): Promise<Set<string>> {
    const limits = planLimits(family)
    const children = (await listChildIds(family._id)).slice(0, limits.children)
    return rankEntitledDevices(limits.devicesPerChild, children, await listActiveDeviceChildIds(family._id, children))
}

// Devices and eligible children are ordered by creation time, with the id breaking ties.
export function rankEntitledDevices(devicesPerChild: number, childIds: string[], devices: {id: string; childId: string}[]): Set<string> {
    const covered = new Set(childIds)
    const positions = new Map<string, number>()
    const ids = new Set<string>()
    for (const device of devices) {
        if (!covered.has(device.childId)) {
            continue
        }
        const position = positions.get(device.childId) ?? 0
        positions.set(device.childId, position + 1)
        if (position < devicesPerChild) {
            ids.add(device.id)
        }
    }
    return ids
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
        throw localizedError(403, "server.errors.childLimit", {plan: limits.name, count: limits.children})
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
        throw localizedError(403, "server.errors.deviceLimit", {plan: limits.name, count: limits.devicesPerChild})
    }
}

// Delete stored schedules when the current family row is not on a paid plan that includes them, then sync.
// The delete checks that row in the same statement as the write. Returns the pruned child ids.
async function pruneStoredSchedules(familyId: string, claim?: {endsAt: Date; claimedAt: Date}): Promise<string[]> {
    const children = await listChildrenWithSchedules(familyId)
    if (!children.length) {
        return []
    }
    const settings = getSettings()
    const plans = planIds.filter((id) => settings.plans[id].customSchedules)
    const cleared = await clearSchedulesIfUnentitled(familyId, plans, activeSubscriptionStatuses, new Date(), settings.plans[settings.promo.plan].customSchedules, claim)
    if (!cleared) {
        return []
    }
    await Promise.all(children.map((childId) => enqueueForChild(childId, "sync")))
    logger.info("Entitlement.pruneSchedules", `Family ${familyId}`, `${children.length} children updated`)
    return children
}

// Prune stored custom schedules the effective plan no longer entitles (for example after a downgrade
// or an ended subscription) and sync the child's devices. Returns the pruned child ids. While the
// promo is running, planLimits still grants schedules and this returns before the delete.
export async function pruneCustomSchedules(family: Doc<FamilyDocument>): Promise<string[]> {
    if (planLimits(family).customSchedules) {
        return []
    }
    return pruneStoredSchedules(family._id)
}

// Same prune, without trusting a family snapshot. Promo expiry uses this after the promo ended,
// when a subscription can have changed since the family was loaded.
export async function prunePromoSchedules(familyId: string, endsAt: Date, claimedAt: Date): Promise<string[]> {
    return pruneStoredSchedules(familyId, {endsAt, claimedAt})
}
