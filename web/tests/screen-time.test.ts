// Effective daily limits, holiday mode and schedule matching.
import {describe, expect, test} from "bun:test"
import {
    activeSchedules,
    ageFromBirth,
    bonusPeriod,
    bonusStatus,
    defaultChildConfig,
    defaultDailyLimitForAge,
    effectiveDay,
    isHolidayActive,
    isHolidayExpired,
    isValidBirthMonth,
    nextPlannedScheduleStart,
    remainingSeconds,
    resolveChildAge,
    windowReopensAt
} from "../shared/screen-time"
import type {ChildConfig} from "../shared/types/domain"

function config(): ChildConfig {
    const base = defaultChildConfig(120, {start: "08:00", end: "21:00"})
    base.dailyLimitMinutes.sat = 240
    base.windows.sun = null
    base.dailyLimitMinutes.sun = null
    return base
}

describe("effectiveDay", () => {
    test("uses the weekday configuration", () => {
        const day = effectiveDay(config(), "2026-09-19")
        expect(day.weekday).toBe("sat")
        expect(day.dailyLimitMinutes).toBe(240)
        expect(day.window).toEqual({start: "08:00", end: "21:00"})
        expect(day.holiday).toBe(false)
    })

    test("null means unlimited and unrestricted", () => {
        const day = effectiveDay(config(), "2026-09-20")
        expect(day.dailyLimitMinutes).toBeNull()
        expect(day.window).toBeNull()
    })

    test("holiday mode overrides the weekday configuration within its dates", () => {
        const withHoliday = {...config(), holiday: {enabled: true, startDate: "2026-12-20", endDate: "2027-01-06", dailyLimitMinutes: 300, window: {start: "09:00", end: "22:30"}}}
        const inside = effectiveDay(withHoliday, "2026-12-25")
        expect(inside.holiday).toBe(true)
        expect(inside.dailyLimitMinutes).toBe(300)
        expect(inside.window).toEqual({start: "09:00", end: "22:30"})
        const outside = effectiveDay(withHoliday, "2027-01-07")
        expect(outside.holiday).toBe(false)
        expect(outside.dailyLimitMinutes).toBe(120)
    })

    test("disabled holiday mode is ignored", () => {
        const withHoliday = {...config(), holiday: {enabled: false, startDate: "2026-12-20", endDate: "2027-01-06", dailyLimitMinutes: 300, window: null}}
        expect(effectiveDay(withHoliday, "2026-12-25").holiday).toBe(false)
    })
})

describe("holiday helpers", () => {
    const holiday = {enabled: true, startDate: "2026-12-20", endDate: "2027-01-06", dailyLimitMinutes: null, window: null}

    test("active and expired detection", () => {
        expect(isHolidayActive(holiday, "2026-12-20")).toBe(true)
        expect(isHolidayActive(holiday, "2027-01-06")).toBe(true)
        expect(isHolidayActive(holiday, "2027-01-07")).toBe(false)
        expect(isHolidayExpired(holiday, "2027-01-06")).toBe(false)
        expect(isHolidayExpired(holiday, "2027-01-07")).toBe(true)
        expect(isHolidayExpired(null, "2027-01-07")).toBe(false)
    })
})

describe("remainingSeconds", () => {
    test("adds extra time and never goes negative", () => {
        expect(remainingSeconds(120, 0, 3600)).toBe(3600)
        expect(remainingSeconds(120, 30, 3600)).toBe(5400)
        expect(remainingSeconds(60, 0, 7200)).toBe(0)
        expect(remainingSeconds(null, 30, 7200)).toBeNull()
    })

    describe("windowReopensAt", () => {
        test("includes the local date when the next window opens on another day", () => {
            const cfg = defaultChildConfig(60, {start: "08:00", end: "21:00"})
            cfg.windows.mon = {start: "08:00", end: "09:00"}
            cfg.windows.tue = {start: "18:00", end: "20:00"}

            expect(windowReopensAt(cfg, new Date("2026-12-07T10:00:00Z"), "UTC")).toEqual({date: "2026-12-08", time: "18:00"})
        })
    })
})

describe("activeSchedules", () => {
    const schedules = [
        {id: "a", name: "Homework", days: ["mon", "tue", "wed", "thu", "fri"] as const, start: "15:00", end: "17:00", action: "allow_only" as const, apps: ["com.school"]},
        {id: "b", name: "Night", days: ["sun"] as const, start: "20:00", end: "21:00", action: "block_all" as const, apps: []}
    ].map((schedule) => ({...schedule, days: [...schedule.days]}))

    test("matches weekday and time", () => {
        expect(activeSchedules(schedules, "mon", "15:30").map((schedule) => schedule.id)).toEqual(["a"])
        expect(activeSchedules(schedules, "mon", "17:00")).toHaveLength(0)
        expect(activeSchedules(schedules, "sun", "20:30").map((schedule) => schedule.id)).toEqual(["b"])
        expect(activeSchedules(schedules, "sat", "15:30")).toHaveLength(0)
    })
})

describe("time bonuses", () => {
    test("periods are Monday to Sunday weeks and calendar months", () => {
        expect(bonusPeriod("2026-11-06", "week")).toEqual({start: "2026-11-02", end: "2026-11-08"})
        expect(bonusPeriod("2026-11-02", "week")).toEqual({start: "2026-11-02", end: "2026-11-08"})
        expect(bonusPeriod("2026-11-08", "week")).toEqual({start: "2026-11-02", end: "2026-11-08"})
        expect(bonusPeriod("2026-12-31", "week")).toEqual({start: "2026-12-28", end: "2027-01-03"})
        expect(bonusPeriod("2028-02-15", "month")).toEqual({start: "2028-02-01", end: "2028-02-29"})
        expect(bonusPeriod("2026-12-31", "month")).toEqual({start: "2026-12-01", end: "2026-12-31"})
    })

    test("counters cap today's bonuses by the daily maximum and what is left", () => {
        const bonuses = {count: 5, period: "month" as const, minutes: 30, maxPerDay: 2}
        expect(bonusStatus(bonuses, "2026-11-06", 3, 1)).toMatchObject({remaining: 2, availableToday: 1, periodStart: "2026-11-01", periodEnd: "2026-11-30"})
        expect(bonusStatus(bonuses, "2026-11-06", 4, 0)).toMatchObject({remaining: 1, availableToday: 1})
        expect(bonusStatus(bonuses, "2026-11-06", 5, 2)).toMatchObject({remaining: 0, availableToday: 0})
    })

    test("time requests stay allowed unless the guardians turned them off", () => {
        const bonuses = {count: 5, period: "month" as const, minutes: 30, maxPerDay: 2}
        expect(bonusStatus(bonuses, "2026-11-06", 0, 0).timeRequests).toBe(true)
        expect(bonusStatus({...bonuses, timeRequests: false}, "2026-11-06", 0, 0).timeRequests).toBe(false)
    })
})

describe("child age and default daily limit", () => {
    test("computes dynamic age from birth year and month", () => {
        expect(ageFromBirth(2018, 6, "2026-05-15")).toBe(7)
        expect(ageFromBirth(2018, 6, "2026-06-01")).toBe(8)
        expect(ageFromBirth(2018, 6, "2026-12-10")).toBe(8)
        expect(ageFromBirth(2026, 12, "2026-12-10")).toBe(0)
        expect(resolveChildAge({birthYear: 2016, birthMonth: 11, age: 5}, "2026-12-10")).toBe(10)
        expect(resolveChildAge({age: 9}, "2026-12-10")).toBe(9)
        expect(resolveChildAge({}, "2026-12-10")).toBeUndefined()
    })

    test("picks age-based default daily screen time limits", () => {
        expect(defaultDailyLimitForAge(undefined)).toBe(30)
        expect(defaultDailyLimitForAge(0)).toBe(30)
        expect(defaultDailyLimitForAge(7)).toBe(30)
        expect(defaultDailyLimitForAge(8)).toBe(45)
        expect(defaultDailyLimitForAge(11)).toBe(45)
        expect(defaultDailyLimitForAge(12)).toBe(60)
        expect(defaultDailyLimitForAge(15)).toBe(60)
        expect(defaultDailyLimitForAge(16)).toBe(120)
        expect(defaultDailyLimitForAge(16, 90)).toBe(90)
    })

    test("validates birth year and month against the family local date", () => {
        expect(isValidBirthMonth(2026, 6, "2026-06-01")).toBe(true)
        expect(isValidBirthMonth(2026, 6, "2026-05-31")).toBe(false)
        expect(isValidBirthMonth(2001, 1, "2026-12-31")).toBe(true)
        expect(isValidBirthMonth(2001, 1, "2027-01-01")).toBe(false)
        expect(isValidBirthMonth(2020, 0, "2026-06-01")).toBe(false)
        expect(isValidBirthMonth(2020, 13, "2026-06-01")).toBe(false)
    })
})

describe("nextPlannedScheduleStart", () => {
    test("returns the allowed window end when blocking before bedtime", () => {
        const cfg = defaultChildConfig(60, {start: "08:00", end: "21:00"})
        // 20:00 in Europe/Berlin (CEST = UTC+2 -> 18:00Z) should lift at 21:00 CEST (19:00Z).
        const next = nextPlannedScheduleStart(cfg, new Date("2026-09-16T18:00:00Z"), "Europe/Berlin")
        expect(next?.toISOString()).toBe("2026-09-16T19:00:00.000Z")
    })

    test("picks an earlier custom schedule start before the window end", () => {
        const cfg = defaultChildConfig(60, {start: "08:00", end: "21:00"})
        cfg.schedules = [{id: "hw", name: "Homework", days: ["wed"], start: "17:00", end: "19:00", action: "allow_only", apps: []}]
        // 2026-09-16 is a Wednesday; 16:00 UTC -> next planned schedule is 17:00 UTC.
        const next = nextPlannedScheduleStart(cfg, new Date("2026-09-16T16:00:00Z"), "UTC")
        expect(next?.toISOString()).toBe("2026-09-16T17:00:00.000Z")
    })

    test("returns null when no allowed windows or schedules exist", () => {
        const cfg = defaultChildConfig(60, {start: "08:00", end: "21:00"})
        cfg.windows = {mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null}
        expect(nextPlannedScheduleStart(cfg, new Date("2026-09-16T18:00:00Z"), "UTC")).toBeNull()
    })

    test("handles holiday windows and overnight window ends", () => {
        const cfg = defaultChildConfig(60, {start: "08:00", end: "21:00"})
        cfg.holiday = {enabled: true, startDate: "2026-09-15", endDate: "2026-09-17", dailyLimitMinutes: 120, window: {start: "22:00", end: "06:00"}}
        // At 2026-09-16 05:00Z, today's overnight window closes at 06:00Z today.
        const next = nextPlannedScheduleStart(cfg, new Date("2026-09-16T05:00:00Z"), "UTC")
        expect(next?.toISOString()).toBe("2026-09-16T06:00:00.000Z")
    })

    test("uses the current day's window and midnight handoffs when overnight hours differ by weekday", () => {
        const cfg = defaultChildConfig(60, {start: "08:00", end: "21:00"})
        // 2026-09-18 is Friday (overnight 22:00-02:00), 2026-09-19 is Saturday (daytime 08:00-21:00).
        cfg.windows.fri = {start: "22:00", end: "02:00"}
        // At Friday 23:00Z, Saturday switches to 08:00-21:00 at midnight, so blocking starts at Saturday 00:00Z (not 02:00Z).
        expect(nextPlannedScheduleStart(cfg, new Date("2026-09-18T23:00:00Z"), "UTC")?.toISOString()).toBe("2026-09-19T00:00:00.000Z")

        // Conversely, when Saturday has overnight 22:00-06:00 and Friday is 08:00-21:00:
        cfg.windows.fri = {start: "08:00", end: "21:00"}
        cfg.windows.sat = {start: "22:00", end: "06:00"}
        // At Saturday 01:00Z, Saturday's window closes at Saturday 06:00Z.
        expect(nextPlannedScheduleStart(cfg, new Date("2026-09-19T01:00:00Z"), "UTC")?.toISOString()).toBe("2026-09-19T06:00:00.000Z")
    })

    test("finds weekly windows resuming after a long unrestricted holiday", () => {
        const cfg = defaultChildConfig(60, {start: "08:00", end: "21:00"})
        cfg.holiday = {enabled: true, startDate: "2026-08-01", endDate: "2026-08-31", dailyLimitMinutes: null, window: null}
        // More than a week left in an unrestricted holiday; regular windows resume on 2026-09-01 at 00:00Z.
        expect(nextPlannedScheduleStart(cfg, new Date("2026-08-05T15:00:00Z"), "UTC")?.toISOString()).toBe("2026-09-01T00:00:00.000Z")
    })

    test("finds sparse weekly windows masked by a short unrestricted holiday", () => {
        const cfg = defaultChildConfig(60, {start: "08:00", end: "21:00"})
        cfg.windows = {mon: null, tue: null, wed: null, thu: null, fri: null, sat: {start: "08:00", end: "21:00"}, sun: null}
        // 2026-09-18 is Friday; a weekend unrestricted holiday masks Saturday 2026-09-19 and ends before today + 7.
        cfg.holiday = {enabled: true, startDate: "2026-09-19", endDate: "2026-09-20", dailyLimitMinutes: null, window: null}
        expect(nextPlannedScheduleStart(cfg, new Date("2026-09-18T15:00:00Z"), "UTC")?.toISOString()).toBe("2026-09-26T00:00:00.000Z")
    })
})
