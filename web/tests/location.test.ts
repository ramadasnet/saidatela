import {expect, test} from "bun:test"
import {ignoreAutoLocation, locationTrigger} from "../server/domain/devices/location"

const now = new Date("2026-10-04T12:00:00Z")
const fix = {latitude: 0, longitude: 0, accuracyMeters: 10, at: now}
const moved = {...fix, latitude: 0.002}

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
