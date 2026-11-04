// Labels on colored fills must stay readable whatever color a parent picks for a child.
import {describe, expect, test} from "bun:test"
import {childColors, fallbackChildColor, readableTextColor} from "../app/utils/colors"

describe("readableTextColor", () => {
    test("uses white on dark and mid tone fills", () => {
        expect(readableTextColor("#3d6fb6")).toBe("#ffffff")
        expect(readableTextColor("#0e1a26")).toBe("#ffffff")
        expect(readableTextColor("#e0562b")).toBe("#ffffff")
        expect(readableTextColor(fallbackChildColor)).toBe("#ffffff")
    })

    test("uses dark text on light fills", () => {
        expect(readableTextColor("#8ccdfa")).toBe("#0e1a26")
        expect(readableTextColor("#d39a1f")).toBe("#0e1a26")
        expect(readableTextColor("#fff")).toBe("#0e1a26")
        expect(readableTextColor("#FFE066")).toBe("#0e1a26")
    })

    test("falls back to white when the color cannot be parsed", () => {
        expect(readableTextColor("var(--ink-3)")).toBe("#ffffff")
        expect(readableTextColor("")).toBe("#ffffff")
    })

    test("gives every palette color a choice", () => {
        for (const color of childColors) {
            expect(["#ffffff", "#0e1a26"]).toContain(readableTextColor(color))
        }
    })
})
