// Self-service time bonuses: a child uses one of the bonuses the guardians granted for the week or month
// (docs/device-api.md "Time bonuses"). A bonus adds extra time; the used time is never reset.
import type {BonusStatus} from "~~/shared/types/api"
import {bonusPeriod, bonusStatus} from "~~/shared/screen-time"
import type {BonusConfig, ChildConfig, ChildDocument, DeviceDocument, FamilyDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {localDate} from "~~/shared/time"
import {createId} from "../../data/ids"
import {countBonusUses, deleteBonusUse, insertBonusUseWithinLimits} from "../../data/records"
import logger from "../../utils/logger"
import {localizedError} from "../../utils/i18n"
import {recordEvent} from "../events/record"
import {addNotification} from "../notifications/notify"
import {addExtraTime} from "../usage/usage"

// Counters of the child's bonuses for the period containing `today`, or null without bonuses.
export async function getBonusStatus(childId: string, config: ChildConfig, today: string): Promise<BonusStatus | null> {
    if (!config.bonuses) {
        return null
    }
    const {start, end} = bonusPeriod(today, config.bonuses.period)
    const used = await countBonusUses(childId, start, end, today)
    return bonusStatus(config.bonuses, today, used.inPeriod, used.onDate)
}

// True when the child has bonuses and every bonus of the current period is used.
export function bonusesUsedUp(status: BonusStatus | null): boolean {
    return Boolean(status && status.remaining === 0)
}

// Use one bonus from a device: adds the bonus minutes to today's extra time, records the timeline
// event and tells the guardians. `bonuses` is the configuration the device enforces.
export async function useBonus(family: Doc<FamilyDocument>, child: Doc<ChildDocument>, device: Doc<DeviceDocument>, bonuses: BonusConfig | null): Promise<void> {
    if (!bonuses) {
        logger.warn("Bonuses.use", `Device ${device._id}`, "Time bonuses are unavailable")
        throw localizedError(400, "server.errors.bonusesDisabled")
    }
    const now = new Date()
    const today = localDate(now, family.timezone)
    const {start, end} = bonusPeriod(today, bonuses.period)
    const id = createId()
    const inserted = await insertBonusUseWithinLimits(
        {id, familyId: family._id, childId: child._id, deviceId: device._id, date: today, minutes: bonuses.minutes, createdAt: now},
        {periodStart: start, periodEnd: end, perPeriod: bonuses.count, perDay: bonuses.maxPerDay}
    )
    if (!inserted) {
        const used = await countBonusUses(child._id, start, end, today)
        const periodLimitReached = used.inPeriod >= bonuses.count
        logger.warn("Bonuses.use", `Device ${device._id}`, periodLimitReached ? "Bonus period limit reached" : "Daily bonus limit reached")
        throw localizedError(409, periodLimitReached ? (bonuses.period === "week" ? "server.errors.bonusesUsedUpWeek" : "server.errors.bonusesUsedUpMonth") : "server.errors.bonusDailyLimit")
    }
    let used: {inPeriod: number; onDate: number}
    try {
        used = await countBonusUses(child._id, start, end, today)
        await addExtraTime(family._id, child._id, today, bonuses.minutes)
    } catch (error) {
        // Give the bonus back: the child must not lose it without getting the time.
        await deleteBonusUse(id)
        throw error
    }
    const data = {minutes: bonuses.minutes, used: used.inPeriod, count: bonuses.count, period: bonuses.period}
    await recordEvent(family._id, child._id, {type: "bonus_used", deviceId: device._id, data})
    await addNotification(family._id, {
        type: "bonus_used",
        title: "server.notifications.bonusUsed.title",
        message: bonuses.period === "week" ? "server.notifications.bonusUsed.messageWeek" : "server.notifications.bonusUsed.messageMonth",
        params: {child: child.name, device: device.name, ...data},
        childId: child._id,
        deviceId: device._id
    })
    logger.info("Bonuses.use", `Child ${child._id}`, `Device ${device._id}`, `${bonuses.minutes} minutes`, `${used.inPeriod}/${bonuses.count} this ${bonuses.period}`)
}
