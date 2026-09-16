// Settings validation and environment coercion.
import {describe, expect, test} from "bun:test"
import {readFileSync} from "node:fs"
import path from "node:path"
import {parseSettings} from "../server/utils/settings"

// Strip the // comments so the shipped JSON5-ish files can be parsed here.
function loadJson(file: string): Record<string, unknown> {
    const raw = readFileSync(path.join(import.meta.dir, "..", file), "utf8").replace(/^\s*\/\/.*$/gm, "")
    return JSON.parse(raw)
}

describe("parseSettings", () => {
    test("the default settings file is valid", () => {
        const settings = parseSettings(loadJson("settings.json"))
        expect(settings.plans.plus.priceEur).toBe(39)
        expect(settings.plans.max.priceEur).toBe(69)
        expect(settings.plans.free.customSchedules).toBe(false)
        expect(settings.screenTime.extraTimePresets).toEqual([10, 20, 30, 45, 60])
    })

    test("coerces string values coming from environment variables", () => {
        const raw = loadJson("settings.json") as Record<string, Record<string, unknown>>
        raw.database!.maxPoolSize = "7"
        raw.logging!.json = "true"
        raw.screenTime!.extraTimePresets = "10,20"
        const settings = parseSettings(raw)
        expect(settings.database.maxPoolSize).toBe(7)
        expect(settings.logging.json).toBe(true)
        expect(settings.screenTime.extraTimePresets).toEqual([10, 20])
    })

    test("rejects invalid values", () => {
        const raw = loadJson("settings.json") as Record<string, Record<string, unknown>>
        raw.screenTime!.defaultWindow = {start: "8:00", end: "21:00"}
        expect(() => parseSettings(raw)).toThrow()
    })
})
