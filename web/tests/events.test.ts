// Server-side Wi-Fi dedupe: only a new SSID becomes a timeline event.
import {describe, expect, test} from "bun:test"

process.env.SDT_security_sessionSecret = "test-secret"

const {batteryBaseline, deviceEventDedupeKey, filterWifiConnections, heartbeatEventDedupeKey, heartbeatEvents, privacyAllowsEvent} = await import("../server/domain/events/record")

test("privacy mode keeps only critical events", () => {
    const critical = ["device_paired", "device_removed", "protection_disabled", "protection_enabled", "extra_time", "bonus_used", "privacy_mode_changed"] as const
    const other = ["wifi_connected", "vpn_connected", "app_installed", "location_updated", "time_requested", "time_request_decided", "app_blocked", "apps_allowed", "setting_changed", "battery_low", "permission_removed"] as const
    for (const type of critical) expect(privacyAllowsEvent(true, type)).toBe(true)
    expect(privacyAllowsEvent(true, "app_used")).toBe(false)
    expect(privacyAllowsEvent(false, "app_used")).toBe(true)
    for (const type of other) {
        expect(privacyAllowsEvent(true, type)).toBe(false)
        expect(privacyAllowsEvent(false, type)).toBe(true)
    }
})

const wifi = (ssid: unknown) => ({type: "wifi_connected", data: {ssid}})

describe("filterWifiConnections", () => {
    test("reconnecting to the same SSID is not an event", () => {
        const {events, lastSsid} = filterWifiConnections("Home", [wifi("Home")])
        expect(events).toHaveLength(0)
        expect(lastSsid).toBe("Home")
    })

    test("a different SSID is recorded and becomes the last one", () => {
        const {events, lastSsid} = filterWifiConnections("Home", [wifi("Cafe")])
        expect(events).toHaveLength(1)
        expect(lastSsid).toBe("Cafe")
    })

    test("a queued batch collapses repeats in order", () => {
        const {events, lastSsid} = filterWifiConnections("Home", [wifi("Cafe"), wifi("Cafe"), wifi("Home"), wifi("Home")])
        expect(events).toHaveLength(2)
        expect(events.map((entry) => entry.data.ssid)).toEqual(["Cafe", "Home"])
        expect(lastSsid).toBe("Home")
    })

    test("the first connection after pairing is recorded", () => {
        const {events, lastSsid} = filterWifiConnections(undefined, [wifi("Home")])
        expect(events).toHaveLength(1)
        expect(lastSsid).toBe("Home")
    })

    test("other event types pass through untouched", () => {
        const batch = [{type: "vpn_connected", data: {name: "ProtonVPN"}}, wifi("Cafe"), {type: "protection_disabled", data: {method: "pin"}}, {type: "protection_disabled", data: {method: "service_stopped"}}]
        const {events, lastSsid} = filterWifiConnections("Home", batch)
        expect(events).toEqual(batch)
        expect(lastSsid).toBe("Cafe")
    })

    test("leading or trailing spaces stay part of the SSID", () => {
        const {events, lastSsid} = filterWifiConnections("Home", [wifi(" Home ")])
        expect(events).toHaveLength(1)
        expect(events[0]?.data.ssid).toBe(" Home ")
        expect(lastSsid).toBe(" Home ")
    })

    test("events without a usable SSID cannot be compared and always pass", () => {
        const {events, lastSsid} = filterWifiConnections("Home", [wifi(""), wifi(null), wifi(42)])
        expect(events).toHaveLength(3)
        expect(lastSsid).toBe("Home")
    })
})

describe("heartbeatEvents", () => {
    const at = new Date()

    test("battery crossing the threshold records one event", () => {
        expect(heartbeatEvents("ios", {batteryLevel: 11, at}, {batteryLevel: 10}, 10)).toEqual([{type: "battery_low", data: {level: 10}}])
        expect(heartbeatEvents("ios", {batteryLevel: 10, at}, {batteryLevel: 9}, 10)).toEqual([])
        expect(heartbeatEvents("ios", undefined, {batteryLevel: 5}, 10)).toEqual([])
    })

    test("a heartbeat without a battery level keeps the last known level as baseline", () => {
        const omitted = {lastBatteryLevel: batteryBaseline({batteryLevel: 11, at}), at}
        expect(omitted.lastBatteryLevel).toBe(11)
        expect(heartbeatEvents("ios", omitted, {batteryLevel: 5}, 10)).toEqual([{type: "battery_low", data: {level: 5}}])
        expect(heartbeatEvents("ios", {batteryLevel: 9, lastBatteryLevel: 11, at}, {batteryLevel: 5}, 10)).toEqual([])
    })

    test("derived events are keyed by the previous heartbeat so retries are idempotent", () => {
        const previousAt = new Date("2026-12-13T17:20:00.000Z")
        expect(heartbeatEventDedupeKey("dev-1", previousAt, {type: "battery_low", data: {level: 5}})).toBe("battery_low:dev-1:2026-12-13T17:20:00.000Z")
        expect(heartbeatEventDedupeKey("dev-1", previousAt, {type: "permission_removed", data: {permission: "location"}})).toBe("permission_removed:dev-1:2026-12-13T17:20:00.000Z:location")
    })

    test("only newly missing permissions are recorded, without a first report or Android tamper duplicates", () => {
        expect(heartbeatEvents("android", {missingPermissions: ["vpn"], at}, {missingPermissions: ["vpn", "location", "device_admin"]}, 10)).toEqual([{type: "permission_removed", data: {permission: "location"}}])
        expect(heartbeatEvents("macos", {missingPermissions: [], at}, {missingPermissions: ["background_service"]}, 10)).toHaveLength(1)
        expect(heartbeatEvents("android", {at}, {missingPermissions: ["location"]}, 10)).toEqual([])
        expect(heartbeatEvents("android", {missingPermissions: [], at}, {}, 10)).toEqual([])
    })
})

describe("deviceEventDedupeKey", () => {
    const at = new Date("2026-12-13T17:20:00.000Z")

    test("keys setting_changed events by device, timestamp, setting and state so retries are idempotent", () => {
        expect(deviceEventDedupeKey("dev-1", {type: "setting_changed", at, data: {setting: "wifi", state: "off"}})).toBe("setting_changed:dev-1:2026-12-13T17:20:00.000Z:wifi:off")
        expect(deviceEventDedupeKey("dev-1", {type: "setting_changed", at, data: {setting: "wifi", state: "on"}})).toBe("setting_changed:dev-1:2026-12-13T17:20:00.000Z:wifi:on")
        expect(deviceEventDedupeKey("dev-1", {type: "wifi_connected", at, data: {ssid: "Home"}})).toBeUndefined()
    })
})
