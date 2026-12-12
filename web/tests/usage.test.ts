// Usage reporting sanity clamps and the local-midnight helper that bounds them.
import {describe, expect, test} from "bun:test"

process.env.SDT_security_sessionSecret = "test-secret"

const {clampUsageReport, projectDeviceUsage} = await import("../server/domain/usage/usage")
const {appUsageMatchesChild} = await import("../server/domain/usage/app-usage")
const {secondsSinceLocalMidnight} = await import("../shared/time")

test("Android app usage must match the current child without making existing Windows reports invalid", () => {
    const android = {platform: "android", childId: "new-child"} as const
    expect(appUsageMatchesChild(android, "old-child")).toBe(false)
    expect(appUsageMatchesChild(android)).toBe(false)
    expect(appUsageMatchesChild(android, "new-child")).toBe(true)
    expect(appUsageMatchesChild({...android, platform: "windows"})).toBe(true)
})

describe("clampUsageReport", () => {
    test("never records negative time", () => {
        expect(clampUsageReport(-100, 3600, 0)).toBe(0)
        expect(clampUsageReport(Number.NaN, 3600, 0)).toBe(0)
    })

    test("a single report cannot exceed the seconds elapsed in the day", () => {
        expect(clampUsageReport(3600, 3600, 0)).toBe(3600)
        // A buggy or compromised device claiming a full day at 10:00 is clamped to the elapsed hour.
        expect(clampUsageReport(86_400, 3600, 0)).toBe(3600)
    })

    test("the day total across devices stays plausible", () => {
        // The sibling device already used half of the elapsed hour: this one can only add the rest.
        expect(clampUsageReport(3600, 3600, 1800)).toBe(1800)
        // Whatever is reported, the sum never passes the elapsed seconds.
        expect(clampUsageReport(100, 3600, 4000)).toBe(0)
    })

    test("legitimate totals are kept", () => {
        expect(clampUsageReport(1260, 7200, 0)).toBe(1260)
        expect(clampUsageReport(1260.9, 7200, 0)).toBe(1260)
    })
})

describe("secondsSinceLocalMidnight", () => {
    test("counts the seconds of the family day so far", () => {
        expect(secondsSinceLocalMidnight(new Date("2026-09-16T10:30:15Z"), "UTC")).toBe(10 * 3600 + 30 * 60 + 15)
        // Same instant in Berlin summer time (UTC+2): 12:30:15 local.
        expect(secondsSinceLocalMidnight(new Date("2026-09-16T10:30:15Z"), "Europe/Berlin")).toBe(12 * 3600 + 30 * 60 + 15)
        expect(secondsSinceLocalMidnight(new Date("2026-09-16T00:00:00Z"), "UTC")).toBe(0)
    })

    test("uses elapsed time across a daylight saving transition", () => {
        // New York springs forward on 2026-03-08 at 02:00. 07:00Z is 03:00 EDT, two real hours after midnight.
        expect(secondsSinceLocalMidnight(new Date("2026-03-08T07:00:00Z"), "America/New_York")).toBe(2 * 3600)
        // New York falls back on 2026-11-01 at 02:00 EDT. 06:30Z is 01:30 EST, two and a half real hours after midnight.
        expect(secondsSinceLocalMidnight(new Date("2026-11-01T06:30:00Z"), "America/New_York")).toBe(2 * 3600 + 30 * 60)
    })
})

describe("projectDeviceUsage", () => {
    test("overlapping reports do not subtract the same excess twice", () => {
        const start = {phone: 100, tablet: 100}
        const elapsed = 150
        const fromPhone = projectDeviceUsage(start, "phone", 100, elapsed)
        const fromTablet = projectDeviceUsage(start, "tablet", 100, elapsed)
        const sum = (devices: Record<string, number>) => Object.values(devices).reduce((total, seconds) => total + seconds, 0)
        expect(sum(fromPhone)).toBe(elapsed)
        expect(sum(fromTablet)).toBe(elapsed)
        // The second heartbeat must observe the first correction. Replaying both against the original snapshot would undershoot.
        const sequential = projectDeviceUsage(fromPhone, "tablet", 100, elapsed)
        expect(sum(sequential)).toBe(elapsed)
        expect(sequential.phone).toBe(fromPhone.phone)
    })
})
