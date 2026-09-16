// Pure screen time rules shared by the server (device state, dashboard) and tests:
// effective daily limit and time window for a date, holiday mode expiry, schedule matching.
import {clockToMinutes, isDateBetween, isWithinWindow, weekdayOfDate} from "./time"
import type {ChildConfig, ClockWindow, HolidayMode, Schedule, Weekday} from "./types/domain"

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

// Build the default configuration for a newly created child.
export function defaultChildConfig(dailyLimitMinutes: number, window: ClockWindow): ChildConfig {
    const days: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
    return {
        dailyLimitMinutes: Object.fromEntries(days.map((day) => [day, dailyLimitMinutes])) as Record<Weekday, number | null>,
        windows: Object.fromEntries(days.map((day) => [day, {...window}])) as Record<Weekday, ClockWindow | null>,
        holiday: null,
        apps: [],
        system: {settingsBlocked: false, storeBlocked: false},
        nextDns: null,
        schedules: []
    }
}
