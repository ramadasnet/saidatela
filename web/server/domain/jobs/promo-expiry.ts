// Once the free promo ended, move the families that relied on it back to their paid plan (or Free).
import {isPlanAtLeast} from "~~/shared/plans"
import {claimPromoExpiry, listActiveDevicesByFamily, listFamiliesPendingPromoExpiry} from "../../data/records"
import {getSettings} from "../../utils/settings"
import {enqueueCommand} from "../devices/commands"
import {paidPlan, planLimits, pruneCustomSchedules} from "../family/entitlement"
import {addNotification} from "../notifications/notify"

/**
 * Prunes what the plan no longer allows, refreshes the devices and notifies the parents, once per family.
 * Limits are also enforced on read, so this makes the change immediate and visible rather than effective.
 * @returns How many families were moved off the promo plan.
 */
export async function expirePromo(): Promise<number> {
    const settings = getSettings()
    const promo = settings.promo
    const now = new Date()
    const endsAt = promo.endsAt ? new Date(promo.endsAt) : null
    if (!endsAt || endsAt > now) {
        return 0
    }
    let count = 0
    for (const family of await listFamiliesPendingPromoExpiry(endsAt)) {
        // Claim the family first, so overlapping runs never notify twice.
        if (!(await claimPromoExpiry(family._id, endsAt, now)) || isPlanAtLeast(paidPlan(family), promo.plan)) {
            continue
        }
        // Pruning already synced the devices of the children that lost schedules.
        const pruned = new Set(await pruneCustomSchedules(family))
        const devices = (await listActiveDevicesByFamily(family._id)).filter((device) => !pruned.has(device.childId))
        await Promise.all(devices.map((device) => enqueueCommand(device, "sync")))
        const limits = planLimits(family)
        await addNotification(family._id, {
            type: "plan_changed",
            title: `Free ${settings.plans[promo.plan].name} ended`,
            message: `Your family is now on the ${limits.name} plan: only the first ${limits.children === 1 ? "child" : `${limits.children} children`} and ${limits.devicesPerChild === 1 ? "device" : `${limits.devicesPerChild} devices`} per child stay protected. Subscribe to protect everyone again.`
        })
        count++
    }
    return count
}
