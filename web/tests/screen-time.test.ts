// Effective daily limits, holiday mode and schedule matching.
import {describe, expect, test} from "bun:test"
import {activeSchedules, defaultChildConfig, effectiveDay, isHolidayActive, isHolidayExpired, remainingSeconds} from "../shared/screen-time"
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
