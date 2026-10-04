// Editor validation must reject blank fields before they are coerced into a blocking limit or a server 400.
import {describe, expect, test} from "bun:test"
import {limitError, windowError} from "../app/utils/validate"

describe("limitError", () => {
    test("accepts a limit that fits in a day", () => {
        expect(limitError(2, 30)).toBe("")
        expect(limitError(0, 0)).toBe("")
        expect(limitError(24, 0)).toBe("")
    })

    test("rejects a limit past 24 hours", () => {
        expect(limitError(24, 1)).not.toBe("")
    })

    test("rejects a cleared input instead of treating it as zero", () => {
        expect(limitError("" as unknown as number, 0)).not.toBe("")
        expect(limitError(1, "" as unknown as number)).not.toBe("")
        expect(limitError(Number.NaN, 0)).not.toBe("")
    })
})

describe("windowError", () => {
    test("allows a range that crosses midnight", () => {
        expect(windowError("22:00", "06:00")).toBe("")
    })

    test("rejects an empty span", () => {
        expect(windowError("08:00", "08:00")).not.toBe("")
    })

    test("rejects a window with a blank end", () => {
        expect(windowError("08:00", "")).not.toBe("")
        expect(windowError("", "21:00")).not.toBe("")
    })
})
