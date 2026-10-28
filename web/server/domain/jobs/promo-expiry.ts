// Once the free promo ended, move the families that relied on it back to their paid plan (or Free).
import {isPlanAtLeast} from "~~/shared/plans"
import {claimPromoExpiry, completePromoExpiry, getFamily, listActiveDevicesByFamily, listFamiliesPendingPromoExpiry, releasePromoExpiryClaim} from "../../data/records"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import {enqueueCommand} from "../devices/commands"
import {paidPlan, planLimits, pruneSchedulesUnlessSubscribed} from "../family/entitlement"
import {disableMcpForFamily} from "../account/preferences"
import {addNotification} from "../notifications/notify"

/**
 * Prunes what the plan no longer allows, refreshes the devices and notifies the parents, once per family.
 * The claim only blocks overlapping runs. Completion is recorded after that work succeeds, so a failed
 * family stays pending and a later run retries it. Limits are also enforced on read.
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
    let failed = 0
    for (const family of await listFamiliesPendingPromoExpiry(endsAt)) {
        const claimedAt = new Date()
        if (!(await claimPromoExpiry(family._id, endsAt, claimedAt))) {
            continue
        }
        try {
            // The family loaded above can be older than a subscription. Prune from the current row.
            const pruned = new Set(await pruneSchedulesUnlessSubscribed(family._id))
            const current = await getFamily(family._id)
            let moved = false
            if (current && !isPlanAtLeast(paidPlan(current), promo.plan)) {
                // The resolved plan may lack MCP: turn the opt-in off for every parent and revoke
                // all assistant sessions, like a billing downgrade does.
                if (!planLimits(current).mcp) {
                    await disableMcpForFamily(family._id)
                }
                const devices = (await listActiveDevicesByFamily(family._id)).filter((device) => !pruned.has(device.childId))
                await Promise.all(devices.map((device) => enqueueCommand(device, "sync")))
                const limits = planLimits(current)
                // The dedupe key (family + promo end) keeps a rerun after a crash between the
                // notification and the completion marker from notifying twice.
                await addNotification(
                    family._id,
                    {
                        type: "plan_changed",
                        title: `Free ${settings.plans[promo.plan].name} ended`,
                        message: `Your family is now on the ${limits.name} plan: only the first ${limits.children === 1 ? "child" : `${limits.children} children`} and ${limits.devicesPerChild === 1 ? "device" : `${limits.devicesPerChild} devices`} per child stay protected. Subscribe to protect everyone again.`
                    },
                    `promo-expiry:${family._id}:${endsAt.toISOString()}`
                )
                moved = true
            }
            if (await completePromoExpiry(family._id, endsAt, claimedAt, new Date())) {
                if (moved) {
                    count++
                }
            } else {
                logger.warn("Jobs.promoExpiry", `Family ${family._id}`, "Claim was lost before completion")
            }
        } catch (error) {
            failed++
            await releasePromoExpiryClaim(family._id, claimedAt, new Date()).catch((releaseError) => logger.error("Jobs.promoExpiry", `Family ${family._id}`, "Claim could not be released", releaseError))
            logger.error("Jobs.promoExpiry", `Family ${family._id}`, error)
        }
    }
    if (failed) {
        throw new Error(`promoExpiry will retry ${failed} ${failed === 1 ? "family" : "families"}`)
    }
    return count
}
