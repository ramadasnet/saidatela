// Validate and normalize the child configuration edited from the dashboard.
import {randomBytes} from "node:crypto"
import {z} from "zod"
import {isHolidayExpired} from "~~/shared/screen-time"
import {locationScheduleRadius, type ChildConfig} from "~~/shared/types/domain"

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM")
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
const weekday = z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])
const appId = z.string().trim().min(1).max(200)
const windowSchema = z.object({start: clock, end: clock}).nullable()
const limitSchema = z.number().int().min(0).max(1440).nullable()

const perWeekday = <T extends z.ZodTypeAny>(schema: T) => z.object({mon: schema, tue: schema, wed: schema, thu: schema, fri: schema, sat: schema, sun: schema})

const scheduleTimingSchema = z.object({
    id: z.string().trim().min(1).max(40).optional(),
    name: z.string().trim().min(1).max(60),
    days: z.array(weekday).min(1),
    start: clock,
    end: clock
})

export const scheduleSchema = scheduleTimingSchema.extend({
    action: z.enum(["allow_only", "block_all"]),
    apps: z.array(appId).max(200).default([])
})

const locationScheduleSchema = scheduleTimingSchema
    .extend({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        radiusMeters: z.number().int().min(locationScheduleRadius.min).max(locationScheduleRadius.max)
    })
    .refine((schedule) => schedule.start !== schedule.end, {message: "Start and end times must differ"})

export const holidaySchema = z
    .object({
        enabled: z.boolean(),
        startDate: isoDate,
        endDate: isoDate,
        dailyLimitMinutes: limitSchema,
        window: windowSchema
    })
    .refine((holiday) => holiday.startDate <= holiday.endDate, {message: "Holiday end date must be after the start date"})
    .nullable()

// Self-service time bonuses: how many per week or month, how long each, and at most how many per day.
export const bonusesSchema = z
    .object({
        count: z.number().int().min(1).max(100),
        period: z.enum(["week", "month"]),
        minutes: z.number().int().min(5).max(240),
        maxPerDay: z.number().int().min(1).max(100),
        timeRequests: z.boolean().optional()
    })
    .refine((bonuses) => bonuses.maxPerDay <= bonuses.count, {message: "The daily maximum cannot exceed the bonuses per period"})
    .nullable()

// Full configuration document. Every part is optional so the dashboard can patch sections independently.
export const childConfigPatchSchema = z.object({
    privacyMode: z.boolean().optional(),
    dailyLimitMinutes: perWeekday(limitSchema).optional(),
    windows: perWeekday(windowSchema).optional(),
    holiday: holidaySchema.optional(),
    apps: z
        .array(z.object({appId, policy: z.enum(["allow_always", "block"])}))
        .max(500)
        .optional(),
    system: z.object({settingsBlocked: z.boolean(), storeBlocked: z.boolean()}).optional(),
    nextDns: z
        .object({enabled: z.boolean(), code: z.string().trim().max(40)})
        .refine((value) => !value.enabled || /^[a-z0-9]{4,12}$/i.test(value.code), {message: "NextDNS config ID must be 4 to 12 letters or digits"})
        .nullable()
        .optional(),
    schedules: z.array(scheduleSchema).max(50).optional(),
    locationSchedules: z.array(locationScheduleSchema).max(50).optional(),
    bonuses: bonusesSchema.optional()
})

export type ChildConfigPatch = z.infer<typeof childConfigPatchSchema>

// Merge a patch into the current configuration, assigning ids to new schedules and de-duplicating apps.
export function applyConfigPatch(current: ChildConfig, patch: ChildConfigPatch): ChildConfig {
    const next: ChildConfig = {...current, ...(patch as Partial<ChildConfig>)}
    if (patch.schedules) {
        next.schedules = patch.schedules.map((schedule) => ({...schedule, id: schedule.id || `sch_${randomBytes(6).toString("hex")}`, apps: schedule.action === "allow_only" ? [...new Set(schedule.apps)] : []}))
    }
    if (patch.locationSchedules) {
        next.locationSchedules = patch.locationSchedules.map((schedule) => ({...schedule, id: schedule.id || `geo_${randomBytes(6).toString("hex")}`}))
    }
    if (patch.apps) {
        const seen = new Map<string, "allow_always" | "block">()
        for (const entry of patch.apps) {
            seen.set(entry.appId, entry.policy)
        }
        next.apps = [...seen.entries()].map(([id, policy]) => ({appId: id, policy}))
    }
    if (patch.nextDns) {
        next.nextDns = {enabled: patch.nextDns.enabled, code: patch.nextDns.code.toLowerCase()}
    }
    return next
}

// Holiday mode switches itself off once the end date has passed in the family timezone.
export function expireHoliday(config: ChildConfig, today: string): {config: ChildConfig; changed: boolean} {
    if (isHolidayExpired(config.holiday, today)) {
        return {config: {...config, holiday: {...config.holiday!, enabled: false}}, changed: true}
    }
    return {config, changed: false}
}
