// Generate the weekly AI advice of the families that turned it on, on their local advice weekday and time.
import {addDays, localDate, localParts, zonedLocalToUtc} from "~~/shared/time"
import {getAiRecommendation, getChild, getFamily, getUser, listAiAdviceFamilyIds, listChildIds, markAiAdvicePending, setAiAdvice} from "../../data/records"
import {preferredLocale} from "../../utils/i18n"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import {generateChildRecommendation, isAiConfigured, type FetchLike} from "../ai/recommendations"
import {planLimits} from "../family/entitlement"
import {addNotification} from "../notifications/notify"

/**
 * Runs hourly. Generates each covered child's advice once per week, turns the toggle off for families whose
 * plan lost it or that ignored the advice for too long. A failed child is retried by the next runs of that day.
 * @returns How many recommendations were generated.
 */
export async function generateWeeklyAdvice(now = new Date(), fetchImpl?: FetchLike): Promise<number> {
    const {adviceWeekday, adviceTime, adviceInactiveWeeks} = getSettings().ai
    const configured = isAiConfigured()
    let count = 0
    let failed = 0
    for (const familyId of await listAiAdviceFamilyIds()) {
        try {
            // Read again: earlier families can take minutes, and a parent may have opted out meanwhile.
            const family = await getFamily(familyId)
            if (!family?.aiAdviceEnabled) {
                continue
            }
            const limits = planLimits(family)
            if (!limits.aiAdvice) {
                await setAiAdvice(familyId, false, now)
                logger.info("Jobs.aiAdvice", `Family ${familyId}`, "Disabled, not included in the plan")
                continue
            }
            const local = localParts(now, family.timezone)
            if (!configured || local.weekday !== adviceWeekday || local.clock < adviceTime) {
                continue
            }
            const pendingSince = family.aiAdvicePendingSince
            if (pendingSince && local.date >= addDays(localDate(pendingSince, family.timezone), adviceInactiveWeeks * 7)) {
                // Notify first, deduped, so a failure of either step is retried by the next run without a second notice.
                await addNotification(
                    familyId,
                    {
                        type: "ai_advice_disabled",
                        title: "server.notifications.aiAdviceDisabled.title",
                        message: "server.notifications.aiAdviceDisabled.message",
                        params: {weeks: adviceInactiveWeeks}
                    },
                    `ai-advice-disabled:${familyId}:${pendingSince.toISOString()}`
                )
                await setAiAdvice(familyId, false, now)
                logger.info("Jobs.aiAdvice", `Family ${familyId}`, `Disabled, ignored since ${pendingSince.toISOString()}`)
                continue
            }
            const dueAt = zonedLocalToUtc(local.date, adviceTime, family.timezone)
            const owner = await getUser(family.ownerUserId)
            const locale = preferredLocale(owner?.preferences?.locale)
            for (const childId of (await listChildIds(familyId)).slice(0, limits.children)) {
                // Advice depends on the age, so children without one are skipped (the overview asks for it).
                const child = await getChild(childId)
                if (!child?.age) {
                    continue
                }
                const previous = await getAiRecommendation(child._id)
                if (previous && previous.createdAt.getTime() >= dueAt.getTime()) {
                    continue
                }
                // A parent may opt out while another child is processed: no data is sent after that.
                if (!(await getFamily(familyId))?.aiAdviceEnabled) {
                    break
                }
                try {
                    const recommendation = await generateChildRecommendation(family, child, child.age, {locale, now, fetchImpl})
                    count++
                    if (recommendation.actions.length) {
                        await markAiAdvicePending(familyId, dueAt)
                    }
                } catch (error) {
                    failed++
                    logger.error("Jobs.aiAdvice", `Child ${child._id}`, error)
                }
            }
        } catch (error) {
            failed++
            logger.error("Jobs.aiAdvice", `Family ${familyId}`, error)
        }
    }
    if (failed) {
        throw new Error(`aiAdvice failed ${failed} ${failed === 1 ? "time" : "times"}`)
    }
    return count
}
