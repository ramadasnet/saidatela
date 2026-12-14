// Server-side Wi-Fi dedupe: only a new SSID becomes a timeline event.
import {describe, expect, test} from "bun:test"

process.env.SDT_security_sessionSecret = "test-secret"

const {batteryBaseline, deviceEventDedupeKey, filterWifiConnections, heartbeatEventDedupeKey, heartbeatEvents, privacyAllowsEvent, wifiHeartbeatTransition} = await import("../server/domain/events/record")

test("privacy mode keeps only critical events", () => {
    const critical = ["device_paired", "device_removed", "protection_disabled", "protection_enabled", "extra_time", "bonus_used", "privacy_mode_changed"] as const
    const other = ["wifi_connected", "vpn_connected", "app_installed", "location_updated", "time_requested", "time_request_decided", "app_blocked", "apps_allowed", "setting_changed", "battery_low", "permission_removed"] as const
    for (const type of critical) expect(privacyAllowsEvent(true, type)).toBe(true)
    expect(privacyAllowsEvent(true, "app_used")).toBe(false)
    expect(privacyAllowsEvent(false, "app_used")).toBe(true)
    expect(privacyAllowsEvent(true, "wifi_disconnected")).toBe(false)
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

describe("Wi-Fi heartbeat events", () => {
    const home = {type: "wifi", ssid: "Home"}
    const away = {type: "cellular"}

    test("brief repeated outages to the same SSID are silent", () => {
        let previous = {at: new Date(0), wifiTimeline: {ssid: "Home"}}
        for (const second of [60, 180, 320]) {
            const lost = wifiHeartbeatTransition(previous, away, new Date(second * 1000), 300)
            expect(lost.events).toEqual([])
            const returned = wifiHeartbeatTransition({at: new Date(second * 1000), wifiTimeline: lost.baseline}, home, new Date((second + 50) * 1000), 300)
            expect(returned).toEqual({baseline: {ssid: "Home"}, events: []})
            previous = {at: new Date((second + 50) * 1000), wifiTimeline: returned.baseline!}
        }
    })

    test("returning after the threshold with no intervening heartbeat records both timestamps", () => {
        const leftAt = new Date(60_000)
        const returnedAt = new Date(leftAt.getTime() + 302_000)
        const initial = {at: new Date(0), network: home}
        const pending = wifiHeartbeatTransition(initial, away, leftAt, 300)
        expect(pending.events).toEqual([])
        const returned = wifiHeartbeatTransition({at: leftAt, wifiTimeline: pending.baseline}, home, returnedAt, 300)
        expect(returned).toEqual({
            baseline: {ssid: "Home"},
            events: [
                {type: "wifi_disconnected", data: {ssid: "Home"}, at: leftAt},
                {type: "wifi_connected", data: {ssid: "Home"}, at: returnedAt}
            ],
            lastSsid: "Home"
        })
        expect(wifiHeartbeatTransition({at: returnedAt, wifiTimeline: returned.baseline}, home, new Date(returnedAt.getTime() + 1000), 300).events).toEqual([])
    })

    test("sustained outages use the configured delay, emit once, and permit same-network reconnection", () => {
        const initial = {at: new Date(0), network: home}
        const pending = wifiHeartbeatTransition(initial, away, new Date(1000), 20)
        const next = {at: new Date(1000), wifiTimeline: pending.baseline}
        expect(wifiHeartbeatTransition(next, away, new Date(20_999), 20).events).toEqual([])
        expect(wifiHeartbeatTransition(next, undefined, new Date(21_000), 20).events).toEqual([])
        const disconnected = wifiHeartbeatTransition(next, away, new Date(21_000), 20)
        expect(disconnected.events).toEqual([{type: "wifi_disconnected", data: {ssid: "Home"}, at: new Date(1000)}])
        const confirmed = {at: new Date(21_000), wifiTimeline: disconnected.baseline}
        expect(wifiHeartbeatTransition(confirmed, away, new Date(30_000), 20).events).toEqual([])
        expect(wifiHeartbeatTransition(confirmed, home, new Date(40_000), 20).events).toEqual([{type: "wifi_connected", data: {ssid: "Home"}, at: new Date(40_000)}])
        expect(wifiHeartbeatTransition(confirmed, {type: "wifi", ssid: "Cafe"}, new Date(40_000), 20).events).toEqual([])
    })
})

describe("Wi-Fi heartbeat and client report reconciliation", () => {
    const home = {type: "wifi", ssid: "Home"}
    const connected = (ssid: string, ms: number) => ({type: "wifi_connected", at: new Date(ms), data: {ssid}})
    const disconnected = {ssid: "Home", awaySince: 1000, disconnected: true} as const
    const pending = {ssid: "Home", awaySince: 1000}

    test("client connections after a recorded outage end it, so the next heartbeat on the same SSID records nothing", () => {
        const reported = filterWifiConnections("Home", [connected("Cafe", 30_000), connected("Home", 31_000)], disconnected)
        expect(reported.events.map((entry) => entry.data.ssid)).toEqual(["Cafe", "Home"])
        expect(reported.lastSsid).toBe("Home")
        expect(reported.timeline).toEqual({ssid: "Home"})
        expect(wifiHeartbeatTransition({at: new Date(21_000), wifiTimeline: reported.timeline}, home, new Date(40_000), 20)).toEqual({baseline: {ssid: "Home"}, events: []})
        // Leaving immediately after the batch attributes the new outage to Home, not the earlier Cafe entry.
        const away = {type: "cellular"}
        const left = wifiHeartbeatTransition({at: new Date(21_000), wifiTimeline: reported.timeline}, away, new Date(35_000), 20)
        expect(wifiHeartbeatTransition({at: new Date(35_000), wifiTimeline: left.baseline}, away, new Date(55_000), 20).events).toEqual([{type: "wifi_disconnected", data: {ssid: "Home"}, at: new Date(35_000)}])
    })

    test("client connections during an unconfirmed outage stop the heartbeat from confirming it on return", () => {
        const reported = filterWifiConnections("Home", [connected("Cafe", 30_000), connected("Home", 31_000)], pending)
        expect(reported.events).toHaveLength(2)
        expect(reported.timeline).toEqual({ssid: "Home"})
        expect(wifiHeartbeatTransition({at: new Date(1000), wifiTimeline: reported.timeline}, home, new Date(400_000), 20).events).toEqual([])
    })

    test("a same-SSID client report after a recorded outage is the reconnection and the heartbeat does not repeat it", () => {
        const reported = filterWifiConnections("Home", [connected("Home", 40_000), connected("Home", 41_000)], disconnected)
        expect(reported.events).toEqual([connected("Home", 40_000)])
        expect(reported.timeline).toEqual({ssid: "Home"})
        expect(wifiHeartbeatTransition({at: new Date(21_000), wifiTimeline: reported.timeline}, home, new Date(42_000), 20).events).toEqual([])
    })

    test("a heartbeat that records the reconnection first moves the last SSID, so the client report is deduplicated", () => {
        const returned = wifiHeartbeatTransition({at: new Date(21_000), wifiTimeline: disconnected}, home, new Date(40_000), 20)
        expect(returned).toEqual({baseline: {ssid: "Home"}, events: [{type: "wifi_connected", data: {ssid: "Home"}, at: new Date(40_000)}], lastSsid: "Home"})
        const reported = filterWifiConnections(returned.lastSsid, [connected("Home", 39_000)], returned.baseline)
        expect(reported.events).toEqual([])
        expect(reported.timeline).toBe(returned.baseline)
    })

    test("a connection queued before the outage does not end it, and the later reconnection is still recorded", () => {
        // A heartbeat saw Home before the queued client report arrived, so the last recorded SSID is still Cafe.
        const stale = filterWifiConnections("Cafe", [connected("Home", 500)], disconnected)
        expect(stale.events).toEqual([connected("Home", 500)])
        expect(stale.lastSsid).toBe("Home")
        expect(stale.timeline).toBe(disconnected)
        const reconnected = filterWifiConnections(stale.lastSsid, [connected("Home", 40_000)], stale.timeline)
        expect(reconnected.events).toEqual([connected("Home", 40_000)])
        expect(reconnected.timeline).toEqual({ssid: "Home"})
    })

    test("a deduplicated same-SSID report leaves an unconfirmed outage for the heartbeat to confirm", () => {
        const reported = filterWifiConnections("Home", [connected("Home", 30_000)], pending)
        expect(reported.events).toEqual([])
        expect(reported.timeline).toBe(pending)
        expect(wifiHeartbeatTransition({at: new Date(1000), wifiTimeline: reported.timeline}, home, new Date(30_000), 20).events).toEqual([
            {type: "wifi_disconnected", data: {ssid: "Home"}, at: new Date(1000)},
            {type: "wifi_connected", data: {ssid: "Home"}, at: new Date(30_000)}
        ])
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
