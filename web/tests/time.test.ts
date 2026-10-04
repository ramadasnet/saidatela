// Timezone helpers must produce family-local dates, weekdays and clock windows.
import {describe, expect, test} from "bun:test"
import {addDays, clockToMinutes, formatDuration, isValidTimezone, isWithinWindow, localParts, minutesToClock, minutesUntilWindowEnd, startOfNextLocalDay, weekdayOfDate, zonedLocalToUtc} from "../shared/time"

describe("localParts", () => {
    test("converts an instant into the family timezone", () => {
        const parts = localParts(new Date("2026-09-16T22:30:00.000Z"), "Europe/Berlin")
        expect(parts.date).toBe("2026-09-17")
        expect(parts.clock).toBe("00:30")
        expect(parts.weekday).toBe("thu")
        expect(parts.minutes).toBe(30)
    })

    test("keeps the UTC date for UTC families", () => {
        const parts = localParts(new Date("2026-09-16T22:30:00.000Z"), "UTC")
        expect(parts.date).toBe("2026-09-16")
        expect(parts.weekday).toBe("wed")
    })
})

describe("windows", () => {
    test("regular window", () => {
        const window = {start: "08:00", end: "21:00"}
        expect(isWithinWindow(clockToMinutes("07:59"), window)).toBe(false)
        expect(isWithinWindow(clockToMinutes("08:00"), window)).toBe(true)
        expect(isWithinWindow(clockToMinutes("20:59"), window)).toBe(true)
        expect(isWithinWindow(clockToMinutes("21:00"), window)).toBe(false)
    })

    test("overnight window spans midnight", () => {
        const window = {start: "21:00", end: "08:00"}
        expect(isWithinWindow(clockToMinutes("23:00"), window)).toBe(true)
        expect(isWithinWindow(clockToMinutes("03:00"), window)).toBe(true)
        expect(isWithinWindow(clockToMinutes("12:00"), window)).toBe(false)
    })

    test("minutes until the window closes", () => {
        expect(minutesUntilWindowEnd(clockToMinutes("20:45"), {start: "08:00", end: "21:00"})).toBe(15)
        expect(minutesUntilWindowEnd(clockToMinutes("23:00"), {start: "21:00", end: "01:00"})).toBe(120)
        expect(minutesUntilWindowEnd(clockToMinutes("07:00"), {start: "08:00", end: "21:00"})).toBeNull()
    })
})

describe("dates", () => {
    test("weekday and arithmetic", () => {
        expect(weekdayOfDate("2026-09-16")).toBe("wed")
        expect(weekdayOfDate("2026-09-20")).toBe("sun")
        expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
        expect(addDays("2026-03-01", -1)).toBe("2026-02-28")
    })

    test("clock conversions and formatting", () => {
        expect(minutesToClock(0)).toBe("00:00")
        expect(minutesToClock(1439)).toBe("23:59")
        expect(minutesToClock(1500)).toBe("01:00")
        expect(formatDuration(0)).toBe("0m")
        expect(formatDuration(59)).toBe("1m")
        expect(formatDuration(3600)).toBe("1h")
        expect(formatDuration(4800)).toBe("1h 20m")
    })

    test("end of the family day is the next local midnight", () => {
        expect(startOfNextLocalDay(new Date("2026-09-16T12:00:00.000Z"), "UTC").toISOString()).toBe("2026-09-17T00:00:00.000Z")
        expect(startOfNextLocalDay(new Date("2026-09-16T12:00:00.000Z"), "Europe/Berlin").toISOString()).toBe("2026-09-16T22:00:00.000Z")
        expect(startOfNextLocalDay(new Date("2026-09-16T22:30:00.000Z"), "Europe/Berlin").toISOString()).toBe("2026-09-17T22:00:00.000Z")
        const havana = zonedLocalToUtc("2026-03-08", "00:00:00", "America/Havana")
        expect(localParts(havana, "America/Havana")).toMatchObject({date: "2026-03-08", clock: "01:00"})
        expect(startOfNextLocalDay(new Date("2026-03-07T18:00:00.000Z"), "America/Havana").toISOString()).toBe(havana.toISOString())
    })

    test("timezone validation", () => {
        expect(isValidTimezone("Europe/Lisbon")).toBe(true)
        expect(isValidTimezone("Mars/Olympus")).toBe(false)
    })
})
