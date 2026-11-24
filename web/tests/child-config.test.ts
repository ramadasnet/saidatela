// Validation and merging of dashboard configuration patches.
import {describe, expect, test} from "bun:test"
import {applyConfigPatch, childConfigPatchSchema, expireHoliday} from "../server/domain/children/config"
import {defaultChildConfig} from "../shared/screen-time"

describe("childConfigPatchSchema", () => {
    test("requires a valid weekly window, coordinates and radius for a location schedule", () => {
        const rule = {name: "Guitar", days: ["mon"], start: "15:00", end: "16:00", latitude: 52.5, longitude: 13.4, radiusMeters: 150}
        const parses = (patch: Partial<typeof rule>) => childConfigPatchSchema.safeParse({locationSchedules: [{...rule, ...patch}]}).success
        expect(parses({})).toBe(true)
        for (const patch of [{end: "15:00"}, {days: []}, {latitude: -91}, {longitude: 181}, {radiusMeters: 49}, {radiusMeters: 5001}]) {
            expect(parses(patch)).toBe(false)
        }
    })
    test("privacy defaults off and accepts only boolean patches", () => {
        const current = defaultChildConfig(120, {start: "08:00", end: "21:00"})
        expect(current.privacyMode).toBe(false)
        expect(applyConfigPatch(current, {}).privacyMode).toBe(false)
        expect(applyConfigPatch(current, childConfigPatchSchema.parse({privacyMode: true})).privacyMode).toBe(true)
        expect(childConfigPatchSchema.safeParse({privacyMode: "true"}).success).toBe(false)
    })
    test("accepts a valid schedule and rejects bad clocks", () => {
        expect(childConfigPatchSchema.safeParse({schedules: [{name: "Homework", days: ["mon"], start: "15:00", end: "17:00", action: "allow_only", apps: ["com.school"]}]}).success).toBe(true)
        expect(childConfigPatchSchema.safeParse({schedules: [{name: "Homework", days: ["mon"], start: "25:00", end: "17:00", action: "allow_only"}]}).success).toBe(false)
        expect(childConfigPatchSchema.safeParse({schedules: [{name: "Homework", days: [], start: "15:00", end: "17:00", action: "block_all"}]}).success).toBe(false)
    })

    test("validates holiday dates and NextDNS ids", () => {
        expect(childConfigPatchSchema.safeParse({holiday: {enabled: true, startDate: "2026-12-20", endDate: "2026-12-10", dailyLimitMinutes: null, window: null}}).success).toBe(false)
        expect(childConfigPatchSchema.safeParse({nextDns: {enabled: true, code: "abc123"}}).success).toBe(true)
        expect(childConfigPatchSchema.safeParse({nextDns: {enabled: true, code: "not valid!"}}).success).toBe(false)
        expect(childConfigPatchSchema.safeParse({nextDns: {enabled: false, code: ""}}).success).toBe(true)
    })
})

describe("applyConfigPatch", () => {
    const current = defaultChildConfig(120, {start: "08:00", end: "21:00"})

    test("assigns schedule ids and clears apps for block_all", () => {
        const next = applyConfigPatch(current, {schedules: [{name: "Night", days: ["sun"], start: "20:00", end: "21:00", action: "block_all", apps: ["com.x"]}]})
        expect(next.schedules).toHaveLength(1)
        expect(next.schedules[0]!.id.startsWith("sch_")).toBe(true)
        expect(next.schedules[0]!.apps).toEqual([])
        expect(next.dailyLimitMinutes.mon).toBe(120)
    })

    test("keeps the last policy for duplicated app ids", () => {
        const next = applyConfigPatch(current, {
            apps: [
                {appId: "com.a", policy: "block"},
                {appId: "com.a", policy: "allow_always"}
            ]
        })
        expect(next.apps).toEqual([{appId: "com.a", policy: "allow_always"}])
    })

    test("lowercases the NextDNS id", () => {
        expect(applyConfigPatch(current, {nextDns: {enabled: true, code: "ABC123"}}).nextDns).toEqual({enabled: true, code: "abc123"})
    })
})

describe("expireHoliday", () => {
    test("disables holiday mode after the end date", () => {
        const config = {...defaultChildConfig(120, {start: "08:00", end: "21:00"}), holiday: {enabled: true, startDate: "2026-01-01", endDate: "2026-01-05", dailyLimitMinutes: 300, window: null}}
        expect(expireHoliday(config, "2026-01-05").changed).toBe(false)
        const result = expireHoliday(config, "2026-01-06")
        expect(result.changed).toBe(true)
        expect(result.config.holiday?.enabled).toBe(false)
    })
})
