// Editor validation must reject blank fields before they are coerced into a blocking limit or a server 400.
import {describe, expect, test} from "bun:test"
import {limitError, windowError} from "../app/utils/validate"
import {translate} from "../shared/i18n"
import en from "../shared/i18n/en"

describe("limitError", () => {
    test("accepts a limit that fits in a day", () => {
        expect(limitError(2, 30)).toBe("")
        expect(limitError(0, 0)).toBe("")
        expect(limitError(24, 0)).toBe("")
    })

    test("rejects a limit past 24 hours", () => {
        expect(limitError(24, 1)).toBe("dashboard.validation.limitRange")
    })

    test("rejects a cleared input instead of treating it as zero", () => {
        expect(limitError("" as unknown as number, 0)).toBe("dashboard.validation.limitMissing")
        expect(limitError(1, "" as unknown as number)).toBe("dashboard.validation.limitMissing")
        expect(limitError(Number.NaN, 0)).toBe("dashboard.validation.limitMissing")
    })
})

describe("windowError", () => {
    test("allows a range that crosses midnight", () => {
        expect(windowError("22:00", "06:00")).toBe("")
    })

    test("rejects an empty span", () => {
        expect(windowError("08:00", "08:00")).toBe("dashboard.validation.windowEmpty")
    })

    test("rejects a window with a blank end", () => {
        expect(windowError("08:00", "")).toBe("dashboard.validation.windowMissing")
        expect(windowError("", "21:00")).toBe("dashboard.validation.windowMissing")
    })
})

describe("messages", () => {
    test("every validation error has a translation", () => {
        for (const key of [limitError(24, 1), limitError(Number.NaN, 0), windowError("08:00", "08:00"), windowError("", "")]) {
            expect(key).not.toBe("")
            expect(translate(en, "en", key as Exclude<typeof key, "">)).not.toBe(key)
        }
    })
})
