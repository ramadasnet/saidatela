// Return the daily usage history of a child for the last N days.
import {z} from "zod"
import type {UsageDaySummary} from "~~/shared/types/api"
import {effectiveDay} from "~~/shared/screen-time"
import {addDays, localDate} from "~~/shared/time"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {getUsageRange, totalsOf} from "../../../domain/usage/usage"

const querySchema = z.object({days: z.coerce.number().int().min(1).max(90).default(14)})

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const child = await requireChild(event, family._id)
    const query = await getValidatedQuery(event, querySchema.parse)
    const today = localDate(new Date(), family.timezone)
    const from = addDays(today, -(query.days - 1))
    const days = await getUsageRange(child._id, from, today)
    const byDate = new Map(days.map((day) => [day.date, day]))
    const result: UsageDaySummary[] = []
    for (let offset = 0; offset < query.days; offset++) {
        const date = addDays(from, offset)
        const totals = totalsOf(byDate.get(date) ?? null, date)
        result.push({date, usedSeconds: totals.usedSeconds, extraMinutes: totals.extraMinutes, dailyLimitMinutes: effectiveDay(child.config, date).dailyLimitMinutes})
    }
    return result
})
