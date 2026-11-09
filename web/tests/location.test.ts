import {expect, test} from "bun:test"
import {Database} from "bun:sqlite"
import {deviceSet, locationAddressCondition, locationSaveCondition} from "../server/data/rows"
import {ignoreAutoLocation, locationTrigger} from "../server/domain/devices/location"

const now = new Date("2026-10-04T12:00:00Z")
const fix = {latitude: 0, longitude: 0, accuracyMeters: 10, at: now}
const moved = {...fix, latitude: 0.002}

test("atomic location saves reject stale manual and auto fixes and delayed addresses", () => {
    const db = new Database(":memory:")
    try {
        db.exec("CREATE TABLE devices (last_location TEXT, last_auto_location_at TEXT)")
        db.exec("INSERT INTO devices DEFAULT VALUES")
        const write = (location: typeof fix, auto = false) => {
            const patch = deviceSet({lastLocation: location, ...(auto ? {lastAutoLocationAt: now} : {})})
            const condition = locationSaveCondition(location, auto ? new Date(now.getTime() - 300_000) : undefined)
            return db.run(`UPDATE devices SET ${patch.sql} WHERE 1 = 1 ${condition.sql}`, [...patch.params, ...condition.params]).changes
        }
        const address = (location: typeof fix) => {
            const patch = deviceSet({lastLocation: {...location, address: "Main Street 1"}})
            const condition = locationAddressCondition(location)
            return db.run(`UPDATE devices SET ${patch.sql} WHERE 1 = 1 ${condition.sql}`, [...patch.params, ...condition.params]).changes
        }
        expect(write(fix, true)).toBe(1)
        expect(address(fix)).toBe(1)
        const newer = {...moved, at: new Date(now.getTime() + 60_000)}
        expect(write(newer)).toBe(1)
        expect(write(fix)).toBe(0)
        expect(write(fix, true)).toBe(0)
        expect(address(fix)).toBe(0)
        expect(address({...newer, longitude: 1})).toBe(0)
        expect(address(newer)).toBe(1)
        expect(JSON.parse((db.query("SELECT last_location FROM devices").get() as {last_location: string}).last_location)).toEqual({...newer, at: newer.at.toISOString(), address: "Main Street 1"})
        expect(write({...newer, at: new Date(now.getTime() + 120_000)}, true)).toBe(0)
    } finally {
        db.close()
    }
})

test("automatic reports require privacy off, elapsed quota and meaningful movement", () => {
    expect(ignoreAutoLocation(false, {}, fix, now, false)).toBe("plan")
    expect(ignoreAutoLocation(false, {}, fix, now)).toBeNull()
    expect(ignoreAutoLocation(true, {}, fix, now)).toBe("privacy_mode")
    expect(ignoreAutoLocation(false, {lastLocation: fix}, fix, now)).toBe("not_moved")
    expect(ignoreAutoLocation(false, {lastLocation: fix}, moved, now)).toBeNull()
    expect(ignoreAutoLocation(false, {lastLocation: {...fix, accuracyMeters: 200}}, {...moved, accuracyMeters: 200}, now)).toBe("not_moved")
    expect(ignoreAutoLocation(false, {lastAutoLocationAt: new Date(now.getTime() - 299_999)}, moved, now)).toBe("throttled")
    expect(ignoreAutoLocation(false, {lastAutoLocationAt: new Date(now.getTime() - 300_000)}, moved, now)).toBeNull()
})

test("only recent pending requests infer a manual legacy report; explicit triggers win", () => {
    expect(locationTrigger(undefined, undefined, now)).toBe("auto")
    expect(locationTrigger(undefined, now, now)).toBe("manual")
    expect(locationTrigger(undefined, new Date(now.getTime() - 600_001), now)).toBe("auto")
    expect(locationTrigger(undefined, new Date(now.getTime() + 1), now)).toBe("auto")
    expect(locationTrigger("manual", undefined, now)).toBe("manual")
    expect(locationTrigger("auto", now, now)).toBe("auto")
})
