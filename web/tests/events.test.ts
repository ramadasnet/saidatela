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
            expect(lost.baseline).toEqual({ssid: "Home", awaySince: second * 1000})
            const returned = wifiHeartbeatTransition({at: new Date(second * 1000), wifiTimeline: lost.baseline}, home, new Date((second + 50) * 1000), 300)
            expect(returned).toEqual({baseline: {ssid: "Home", awaySince: second * 1000, returnedAt: (second + 50) * 1000}, events: []})
            previous = {at: new Date((second + 50) * 1000), wifiTimeline: returned.baseline!}
        }
    })

    test("a heartbeat back on the same SSID never confirms the outage from its own arrival time", () => {
        // A 30 second drop seen by an idle heartbeat, and the next heartbeat on Wi-Fi only 15 minutes later.
        const initial = {at: new Date(0), network: home}
        const pending = wifiHeartbeatTransition(initial, away, new Date(60_000), 300)
        const returned = wifiHeartbeatTransition({at: new Date(60_000), wifiTimeline: pending.baseline}, home, new Date(960_000), 300)
        expect(returned).toEqual({baseline: {ssid: "Home", awaySince: 60_000, returnedAt: 960_000}, events: []})
        // Still on Wi-Fi: the first return is kept.
        const still = wifiHeartbeatTransition({at: new Date(960_000), wifiTimeline: returned.baseline}, home, new Date(1_020_000), 300)
        expect(still).toEqual({baseline: returned.baseline, events: []})
        // Leaving again starts a new outage instead of measuring from the old one.
        const left = wifiHeartbeatTransition({at: new Date(1_020_000), wifiTimeline: still.baseline}, away, new Date(1_080_000), 300)
        expect(left).toEqual({baseline: {ssid: "Home", awaySince: 1_080_000}, events: []})
    })

    test("a Wi-Fi heartbeat without an SSID marks a pending outage as returned and keeps the last observation", () => {
        const hidden = {type: "wifi", ssid: null}
        expect(wifiHeartbeatTransition({at: new Date(1000), wifiTimeline: {ssid: "Home", awaySince: 1000}}, hidden, new Date(5000), 20)).toEqual({baseline: {ssid: "Home", awaySince: 1000, returnedAt: 5000}, events: []})
        const seen = {ssid: "Home", observedAt: 1000}
        expect(wifiHeartbeatTransition({at: new Date(1000), wifiTimeline: seen}, hidden, new Date(5000), 20).baseline).toBe(seen)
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

    test("a zero delay records the outage on the first off-Wi-Fi heartbeat", () => {
        const left = wifiHeartbeatTransition({at: new Date(0), wifiTimeline: {ssid: "Home", observedAt: 0}}, away, new Date(5000), 0)
        expect(left).toEqual({baseline: {ssid: "Home", awaySince: 5000, disconnected: true}, events: [{type: "wifi_disconnected", data: {ssid: "Home"}, at: new Date(5000)}]})
    })
})

describe("Wi-Fi heartbeat and client report reconciliation", () => {
    const home = {type: "wifi", ssid: "Home"}
    const away = {type: "cellular"}
    const hidden = {type: "wifi", ssid: null}
    const connected = (ssid: string, ms: number) => ({type: "wifi_connected", at: new Date(ms), data: {ssid}})
    const disconnect = (ms: number) => ({type: "wifi_disconnected", at: new Date(ms), data: {ssid: "Home"}})
    const disconnected = {ssid: "Home", awaySince: 1000, disconnected: true} as const
    const pending = {ssid: "Home", awaySince: 1000}

    test("a debounced off-Wi-Fi heartbeat measures the outage from Android's first observation", () => {
        const previous = {at: new Date(10_000), wifiTimeline: {ssid: "Home", observedAt: 10_000}}
        const lost = wifiHeartbeatTransition(previous, away, new Date(80_000), 300, 20_000)
        expect(lost.events).toEqual([])
        const returned = filterWifiConnections("Home", [connected("Home", 325_000)], lost.baseline, 300)
        expect(returned.events).toEqual([disconnect(20_000), connected("Home", 325_000)])
    })

    test("an Android outage cannot start before the last Wi-Fi observation or after the heartbeat", () => {
        const previous = {at: new Date(10_000), wifiTimeline: {ssid: "Home", observedAt: 10_000}}
        expect(wifiHeartbeatTransition(previous, away, new Date(80_000), 300, 1_000).baseline?.awaySince).toBe(10_000)
        expect(wifiHeartbeatTransition(previous, away, new Date(80_000), 300, 90_000).baseline?.awaySince).toBe(80_000)
    })

    test("client connections after a recorded outage end it, so the next heartbeat on the same SSID records nothing", () => {
        const reported = filterWifiConnections("Home", [connected("Cafe", 30_000), connected("Home", 31_000)], disconnected, 20)
        expect(reported.events.map((entry) => entry.data.ssid)).toEqual(["Cafe", "Home"])
        expect(reported.lastSsid).toBe("Home")
        expect(reported.timeline).toEqual({ssid: "Home", observedAt: 31_000})
        expect(wifiHeartbeatTransition({at: new Date(21_000), wifiTimeline: reported.timeline}, home, new Date(40_000), 20)).toEqual({baseline: {ssid: "Home", observedAt: 40_000}, events: []})
        // Leaving immediately after the batch attributes the new outage to Home, not the earlier Cafe entry.
        const left = wifiHeartbeatTransition({at: new Date(21_000), wifiTimeline: reported.timeline}, away, new Date(35_000), 20)
        expect(wifiHeartbeatTransition({at: new Date(35_000), wifiTimeline: left.baseline}, away, new Date(55_000), 20).events).toEqual([{type: "wifi_disconnected", data: {ssid: "Home"}, at: new Date(35_000)}])
    })

    test("client connections to another network during an unconfirmed outage end it silently", () => {
        const reported = filterWifiConnections("Home", [connected("Cafe", 30_000), connected("Home", 31_000)], pending, 20)
        expect(reported.events).toEqual([connected("Cafe", 30_000), connected("Home", 31_000)])
        expect(reported.timeline).toEqual({ssid: "Home", observedAt: 31_000})
        expect(wifiHeartbeatTransition({at: new Date(1000), wifiTimeline: reported.timeline}, home, new Date(400_000), 20).events).toEqual([])
    })

    test("a same-SSID client report after a recorded outage is the reconnection and the heartbeat does not repeat it", () => {
        const reported = filterWifiConnections("Home", [connected("Home", 40_000), connected("Home", 41_000)], disconnected, 20)
        expect(reported.events).toEqual([connected("Home", 40_000)])
        expect(reported.timeline).toEqual({ssid: "Home", observedAt: 41_000})
        expect(wifiHeartbeatTransition({at: new Date(21_000), wifiTimeline: reported.timeline}, home, new Date(42_000), 20).events).toEqual([])
    })

    test("a heartbeat that records the reconnection first moves the last SSID, so the client report is deduplicated", () => {
        const returned = wifiHeartbeatTransition({at: new Date(21_000), wifiTimeline: disconnected}, home, new Date(40_000), 20)
        expect(returned).toEqual({baseline: {ssid: "Home", observedAt: 40_000}, events: [{type: "wifi_connected", data: {ssid: "Home"}, at: new Date(40_000)}], lastSsid: "Home"})
        const reported = filterWifiConnections(returned.lastSsid, [connected("Home", 39_000)], returned.baseline, 20)
        expect(reported.events).toEqual([])
        expect(reported.timeline).toBe(returned.baseline)
    })

    test("a connection queued before the outage does not end it, and the later reconnection is still recorded", () => {
        // A heartbeat saw Home before the queued client report arrived, so the last recorded SSID is still Cafe.
        const stale = filterWifiConnections("Cafe", [connected("Home", 500)], disconnected, 20)
        expect(stale.events).toEqual([connected("Home", 500)])
        expect(stale.lastSsid).toBe("Home")
        expect(stale.timeline).toBe(disconnected)
        const reconnected = filterWifiConnections(stale.lastSsid, [connected("Home", 40_000)], stale.timeline, 20)
        expect(reconnected.events).toEqual([connected("Home", 40_000)])
        expect(reconnected.timeline).toEqual({ssid: "Home", observedAt: 40_000})
    })

    test("a same-SSID reconnection report past the threshold confirms the outage with both timestamps", () => {
        const reported = filterWifiConnections("Home", [connected("Home", 30_000)], pending, 20)
        expect(reported.events).toEqual([disconnect(1000), connected("Home", 30_000)])
        expect(reported.lastSsid).toBe("Home")
        expect(reported.timeline).toEqual({ssid: "Home", observedAt: 30_000})
        expect(wifiHeartbeatTransition({at: new Date(1000), wifiTimeline: reported.timeline}, home, new Date(31_000), 20).events).toEqual([])
    })

    test("a same-SSID reconnection report before the threshold ends the pending outage silently", () => {
        const reported = filterWifiConnections("Home", [connected("Home", 10_000)], pending, 20)
        expect(reported.events).toEqual([])
        expect(reported.timeline).toEqual({ssid: "Home", observedAt: 10_000})
        // A later off-Wi-Fi heartbeat past the threshold measures a new outage, not the stale one.
        const left = wifiHeartbeatTransition({at: new Date(1000), wifiTimeline: reported.timeline}, away, new Date(60_000), 20)
        expect(left).toEqual({baseline: {ssid: "Home", awaySince: 60_000}, events: []})
    })

    test("a reconnection report after the heartbeat that saw the return still uses its own timestamp", () => {
        const returned = wifiHeartbeatTransition({at: new Date(1000), wifiTimeline: pending}, home, new Date(900_000), 20)
        expect(returned.events).toEqual([])
        expect(filterWifiConnections("Home", [connected("Home", 10_000)], returned.baseline, 20).events).toEqual([])
        expect(filterWifiConnections("Home", [connected("Home", 30_000)], returned.baseline, 20).events).toEqual([disconnect(1000), connected("Home", 30_000)])
        // The heartbeat bounds a report timestamped after it (device clock ahead).
        expect(filterWifiConnections("Home", [connected("Home", 40_000)], {...pending, returnedAt: 15_000}, 20).events).toEqual([])
    })

    test("named reports seed the baseline for heartbeats without an SSID, so leaving Wi-Fi is recorded", () => {
        const seeded = filterWifiConnections(undefined, [connected("Home", 5000)], undefined, 20)
        expect(seeded.events).toEqual([connected("Home", 5000)])
        expect(seeded.timeline).toEqual({ssid: "Home", observedAt: 5000})
        const onWifi = wifiHeartbeatTransition({at: new Date(5000), wifiTimeline: seeded.timeline}, hidden, new Date(10_000), 20)
        expect(onWifi.baseline).toBe(seeded.timeline)
        const left = wifiHeartbeatTransition({at: new Date(10_000), wifiTimeline: onWifi.baseline}, away, new Date(20_000), 20)
        const confirmed = wifiHeartbeatTransition({at: new Date(20_000), wifiTimeline: left.baseline}, away, new Date(45_000), 20)
        expect(confirmed.events).toEqual([disconnect(20_000)])
    })

    test("a deduplicated named report still moves the baseline, but a queued older one does not", () => {
        const seen = {ssid: "Home", observedAt: 10_000}
        const moved = filterWifiConnections("Cafe", [connected("Cafe", 20_000)], seen, 20)
        expect(moved.events).toEqual([])
        expect(moved.timeline).toEqual({ssid: "Cafe", observedAt: 20_000})
        const stale = filterWifiConnections("Home", [connected("Cafe", 5000)], seen, 20)
        expect(stale.events).toEqual([connected("Cafe", 5000)])
        expect(stale.timeline).toBe(seen)
    })
})

describe("deviceEventDedupeKey", () => {
    const at = new Date("2026-12-13T17:20:00.000Z")

    test("keys setting_changed events by device, timestamp, setting and state so retries are idempotent", () => {
        expect(deviceEventDedupeKey("dev-1", {type: "setting_changed", at, data: {setting: "wifi", state: "off"}})).toBe("setting_changed:dev-1:2026-12-13T17:20:00.000Z:wifi:off")
        expect(deviceEventDedupeKey("dev-1", {type: "setting_changed", at, data: {setting: "wifi", state: "on"}})).toBe("setting_changed:dev-1:2026-12-13T17:20:00.000Z:wifi:on")
        expect(deviceEventDedupeKey("dev-1", {type: "wifi_connected", at, data: {ssid: "Home"}})).toBeUndefined()
    })

    test("keys a report-derived wifi_disconnected by device and outage start so a retried batch records it once", () => {
        expect(deviceEventDedupeKey("dev-1", {type: "wifi_disconnected", at, data: {ssid: "Home"}})).toBe("wifi_disconnected:dev-1:2026-12-13T17:20:00.000Z")
    })
})
