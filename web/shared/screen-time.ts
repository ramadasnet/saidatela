// Pure screen time rules shared by the server (device state, dashboard) and tests:
// effective daily limit and time window for a date, holiday mode expiry, schedule matching, bonus periods.
import {addDays, clockToMinutes, isDateBetween, isWithinWindow, localDate, localParts, minutesToClock, weekdayOfDate, zonedLocalToUtc} from "./time"
import type {BonusStatus} from "./types/api"
import {weekdays, type BonusConfig, type BonusPeriod, type ChildConfig, type ClockWindow, type HolidayMode, type Schedule, type Weekday} from "./types/domain"

export interface EffectiveDay {
    date: string
    weekday: Weekday
    dailyLimitMinutes: number | null
    window: ClockWindow | null
    holiday: boolean
}

// Whether holiday mode is currently in effect for a local date.
export function isHolidayActive(holiday: HolidayMode | null | undefined, date: string): boolean {
    return Boolean(holiday && holiday.enabled && holiday.startDate && holiday.endDate && isDateBetween(date, holiday.startDate, holiday.endDate))
}

// Holiday mode deactivates itself once its end date has passed.
export function isHolidayExpired(holiday: HolidayMode | null | undefined, date: string): boolean {
    return Boolean(holiday && holiday.enabled && holiday.endDate && date > holiday.endDate)
}

// Resolve the limit and window that apply to a given local date, taking holiday mode into account.
export function effectiveDay(config: ChildConfig, date: string): EffectiveDay {
    const weekday = weekdayOfDate(date)
    if (isHolidayActive(config.holiday, date)) {
        return {date, weekday, dailyLimitMinutes: config.holiday!.dailyLimitMinutes, window: config.holiday!.window, holiday: true}
    }
    return {date, weekday, dailyLimitMinutes: config.dailyLimitMinutes[weekday] ?? null, window: config.windows[weekday] ?? null, holiday: false}
}

// Remaining seconds for the day, or null when the limit is unlimited.
export function remainingSeconds(dailyLimitMinutes: number | null, extraMinutes: number, usedSeconds: number): number | null {
    if (dailyLimitMinutes === null) {
        return null
    }
    return Math.max(0, dailyLimitMinutes * 60 + extraMinutes * 60 - usedSeconds)
}

// Schedules active for a weekday and clock time.
export function activeSchedules(schedules: Schedule[], weekday: Weekday, clock: string): Schedule[] {
    const minutes = clockToMinutes(clock)
    return schedules.filter((schedule) => schedule.days.includes(weekday) && isWithinWindow(minutes, {start: schedule.start, end: schedule.end}))
}

// Whether a local minute (0-1439) is allowed by a day's window (null means unrestricted).
function isWindowOpenAt(window: ClockWindow | null, minutes: number): boolean {
    return window === null || isWithinWindow(minutes, window)
}

// Next local date and clock (family timezone) when the allowed window opens, or null while `now` is
// inside it (or when no window opens within the next week).
export function windowReopensAt(config: ChildConfig, now: Date, timezone: string): {date: string; time: string} | null {
    const {date: today, minutes} = localParts(now, timezone)
    if (isWindowOpenAt(effectiveDay(config, today).window, minutes)) {
        return null
    }
    for (let offset = 0; offset <= 7; offset++) {
        const window = effectiveDay(config, addDays(today, offset)).window
        // A day opens either at midnight or at its window start, whichever comes first and lies ahead.
        const starts = window ? [0, clockToMinutes(window.start)].sort((a, b) => a - b) : [0]
        const start = starts.find((candidate) => (offset > 0 || candidate > minutes) && isWindowOpenAt(window, candidate))
        if (start !== undefined) {
            return {date: addDays(today, offset), time: minutesToClock(start)}
        }
    }
    return null
}

// Earliest instant strictly after `now` when a planned schedule kicks in (an allowed window ending,
// or a custom schedule starting) in the family timezone. Returns null when no planned schedule exists.
export function nextPlannedScheduleStart(config: ChildConfig, now: Date, timezone: string): Date | null {
    const today = localDate(now, timezone)
    const nowMs = now.getTime()
    let earliest: Date | null = null
    const consider = (candidate: Date) => {
        const ms = candidate.getTime()
        if (ms > nowMs && (!earliest || ms < earliest.getTime())) {
            earliest = candidate
        }
    }
    const scanDate = (date: string) => {
        const day = effectiveDay(config, date)
        // Devices evaluate each calendar day against that day's window, so both normal and overnight
        // windows close at `day.window.end` on `date` itself (unless end is 00:00).
        if (day.window && day.window.start !== day.window.end && clockToMinutes(day.window.end) > 0) {
            consider(zonedLocalToUtc(date, day.window.end, timezone))
        }
        // When the previous day was open at 23:59 and this day starts closed at 00:00, blocking begins at midnight.
        const prevDay = effectiveDay(config, addDays(date, -1))
        if (isWindowOpenAt(prevDay.window, 1439) && !isWindowOpenAt(day.window, 0)) {
            consider(zonedLocalToUtc(date, "00:00", timezone))
        }
        for (const schedule of config.schedules) {
            if (schedule.days.includes(day.weekday)) {
                consider(zonedLocalToUtc(date, schedule.start, timezone))
            }
        }
    }
    // Scan today through the next 7 days (full week wrap).
    for (let offset = 0; offset <= 7; offset++) {
        scanDate(addDays(today, offset))
    }
    // If an active or upcoming holiday masked the days in the 7-day horizon, also scan the week after
    // it ends so unrestricted holidays still find sparse or resuming weekly windows afterwards.
    if (!earliest && config.holiday?.enabled && config.holiday.endDate && config.holiday.endDate >= today) {
        const resumeDate = addDays(config.holiday.endDate, 1)
        for (let offset = 0; offset < 7; offset++) {
            scanDate(addDays(resumeDate, offset))
        }
    }
    return earliest
}

// Build the default configuration for a newly created child.
export function defaultChildConfig(dailyLimitMinutes: number, window: ClockWindow): ChildConfig {
    const days: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
    return {
        dailyLimitMinutes: Object.fromEntries(days.map((day) => [day, dailyLimitMinutes])) as Record<Weekday, number | null>,
        windows: Object.fromEntries(days.map((day) => [day, {...window}])) as Record<Weekday, ClockWindow | null>,
        privacyMode: false,
        holiday: null,
        apps: [],
        system: {settingsBlocked: false, storeBlocked: false},
        nextDns: null,
        schedules: [],
        locationSchedules: [],
        bonuses: null
    }
}

// Compute a child's current age in full years from birth year and month (1-12).
export function ageFromBirth(birthYear: number, birthMonth: number, referenceDate?: string | Date): number {
    let year: number
    let month: number
    if (typeof referenceDate === "string") {
        year = Number(referenceDate.slice(0, 4))
        month = Number(referenceDate.slice(5, 7))
    } else {
        const date = referenceDate ?? new Date()
        year = date.getFullYear()
        month = date.getMonth() + 1
    }
    return Math.max(0, year - birthYear - (month < birthMonth ? 1 : 0))
}

// Resolve a child's age dynamically from birth month/year when available, falling back to legacy static age.
export function resolveChildAge(child: {birthYear?: number; birthMonth?: number; age?: number}, referenceDate?: string | Date): number | undefined {
    if (child.birthYear !== undefined && child.birthMonth !== undefined) {
        return ageFromBirth(child.birthYear, child.birthMonth, referenceDate)
    }
    return child.age
}

// Whether a birth year and month (1-12) fall within the last 25 years and not in the future for `referenceDate` (YYYY-MM-DD).
export function isValidBirthMonth(birthYear: number, birthMonth: number, referenceDate: string): boolean {
    const year = Number(referenceDate.slice(0, 4))
    const month = Number(referenceDate.slice(5, 7))
    return birthMonth >= 1 && birthMonth <= 12 && birthYear >= year - 25 && (birthYear < year || (birthYear === year && birthMonth <= month))
}

// Default daily screen time limit (minutes) based on the child's age.
// Under 8 (or unknown): 30 min; under 12: 45 min; under 16: 60 min; 16+: configured fallback.
export function defaultDailyLimitForAge(age: number | undefined, fallbackMinutes = 120): number {
    if (age === undefined || age < 8) {
        return 30
    }
    if (age < 12) {
        return 45
    }
    if (age < 16) {
        return 60
    }
    return fallbackMinutes
}

// Local dates of the week (Monday to Sunday) or calendar month containing `date`.
export function bonusPeriod(date: string, period: BonusPeriod): {start: string; end: string} {
    if (period === "week") {
        const start = addDays(date, -weekdays.indexOf(weekdayOfDate(date)))
        return {start, end: addDays(start, 6)}
    }
    const start = `${date.slice(0, 7)}-01`
    return {start, end: addDays(`${addDays(start, 31).slice(0, 7)}-01`, -1)}
}

// Counters of a bonus configuration for the period containing `today`.
export function bonusStatus(config: BonusConfig, today: string, usedInPeriod: number, usedToday: number): BonusStatus {
    const {start, end} = bonusPeriod(today, config.period)
    const remaining = Math.max(0, config.count - usedInPeriod)
    return {...config, timeRequests: config.timeRequests !== false, periodStart: start, periodEnd: end, usedInPeriod, usedToday, remaining, availableToday: Math.max(0, Math.min(remaining, config.maxPerDay - usedToday))}
}
