// Effective daily limits, holiday mode and schedule matching.
import {describe, expect, test} from "bun:test"
import {activeSchedules, ageFromBirth, bonusPeriod, bonusStatus, defaultChildConfig, defaultDailyLimitForAge, effectiveDay, isHolidayActive, isHolidayExpired, isValidBirthMonth, remainingSeconds, resolveChildAge} from "../shared/screen-time"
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
