// Dotted version ordering of the child app versions.
import {describe, expect, test} from "bun:test"
import {compareVersions} from "../server/utils/apps"

describe("compareVersions", () => {
    test("compares numeric parts numerically, not lexically", () => {
        expect(compareVersions("1.10.0", "1.2.0")).toBeGreaterThan(0)
        expect(compareVersions("1.2.0", "1.10.0")).toBeLessThan(0)
    })

    test("equal versions compare to zero", () => {
        expect(compareVersions("1.2.3", "1.2.3")).toBe(0)
    })

    test("missing parts count as zero", () => {
        expect(compareVersions("1.2", "1.2.0")).toBe(0)
        expect(compareVersions("1.2.1", "1.2")).toBeGreaterThan(0)
    })

    test("non-numeric parts compare as text", () => {
        expect(compareVersions("1.2-beta", "1.2-alpha")).toBeGreaterThan(0)
        expect(compareVersions("1.2.0", "1.2.beta")).toBeLessThan(0)
    })
})
