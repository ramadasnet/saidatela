// Usage reporting sanity clamps and the local-midnight helper that bounds them.
import {describe, expect, test} from "bun:test"

process.env.SAIDATELA_security_sessionSecret = "test-secret"

const {clampUsageReport} = await import("../server/domain/usage/usage")
const {secondsSinceLocalMidnight} = await import("../shared/time")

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
})
