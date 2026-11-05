// Server-side Wi-Fi dedupe: only a new SSID becomes a timeline event.
import {describe, expect, test} from "bun:test"

process.env.SDT_security_sessionSecret = "test-secret"

const {filterWifiConnections} = await import("../server/domain/events/record")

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
