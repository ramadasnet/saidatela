import {expect, test} from "bun:test"
import {Database} from "bun:sqlite"
import {deviceSet, locationAddressCondition, locationSaveCondition} from "../server/data/rows"
import {ignoreAutoLocation, locationFixTime, locationTrigger, staleLocation} from "../server/domain/devices/location"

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
            const condition = locationSaveCondition(location, new Date(now.getTime() + 180_000), auto ? new Date(now.getTime() - 300_000) : undefined)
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

test("fix times are capped and future stored clocks do not control freshness or movement", () => {
    const future = new Date(now.getTime() + 86_400_000)
    const earlier = new Date(now.getTime() - 60_000)
    expect(locationFixTime(undefined, now)).toEqual(now)
    expect(locationFixTime(future, now)).toEqual(now)
    expect(locationFixTime(earlier, now)).toEqual(earlier)
    expect(staleLocation(undefined, fix, now)).toBe(false)
    expect(staleLocation({...fix, at: future}, {...fix, at: earlier}, now)).toBe(false)
    expect(staleLocation(fix, {...fix, at: earlier}, now)).toBe(true)
    expect(ignoreAutoLocation(false, {lastLocation: {...fix, at: future}}, fix, now)).toBeNull()
    expect(ignoreAutoLocation(false, {lastLocation: {...fix, at: future}, lastAutoLocationAt: now}, fix, now)).toBe("throttled")
})

test("atomic writes recover from future stored clocks without overwriting valid newer fixes", () => {
    const db = new Database(":memory:")
    try {
        db.exec("CREATE TABLE devices (last_location TEXT, last_auto_location_at TEXT)")
        const received = new Date()
        const corrected = {...fix, at: new Date(received.getTime() - 60_000)}
        const future = {...fix, at: new Date(received.getTime() + 86_400_000)}
        const patch = deviceSet({lastLocation: corrected})
        for (const auto of [false, true]) {
            db.exec("DELETE FROM devices")
            db.run("INSERT INTO devices (last_location) VALUES (?)", [JSON.stringify(future)])
            const condition = locationSaveCondition(corrected, received, auto ? new Date(received.getTime() - 300_000) : undefined)
            expect(db.run(`UPDATE devices SET ${patch.sql} WHERE 1 = 1 ${condition.sql}`, [...patch.params, ...condition.params]).changes).toBe(1)
            db.run("UPDATE devices SET last_location = ?", [JSON.stringify({...fix, at: received})])
            expect(db.run(`UPDATE devices SET ${patch.sql} WHERE 1 = 1 ${condition.sql}`, [...patch.params, ...condition.params]).changes).toBe(0)
            const delayed = locationSaveCondition(corrected, new Date(received.getTime() - 120_000))
            expect(db.run(`UPDATE devices SET ${patch.sql} WHERE 1 = 1 ${delayed.sql}`, [...patch.params, ...delayed.params]).changes).toBe(0)
        }
    } finally {
        db.close()
    }
})

test("only recent pending requests infer a manual legacy report; explicit triggers win", () => {
    expect(locationTrigger(undefined, undefined, now)).toBe("auto")
    expect(locationTrigger(undefined, now, now)).toBe("manual")
    expect(locationTrigger(undefined, new Date(now.getTime() - 600_001), now)).toBe("auto")
    expect(locationTrigger(undefined, new Date(now.getTime() + 1), now)).toBe("auto")
    expect(locationTrigger("manual", undefined, now)).toBe("manual")
    expect(locationTrigger("auto", now, now)).toBe("auto")
})
