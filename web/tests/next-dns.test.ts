import {describe, expect, test} from "bun:test"
import {androidMajorVersion, privateDnsRecommendation, privateDnsUnsupported, shouldWarnAboutPrivateDnsAfterDisable} from "../shared/next-dns"
import type {DeviceSummary} from "../shared/types/api"

describe("Android Private DNS recommendation", () => {
    const device = {platform: "android", status: "active", osVersion: "14", entitled: true, lastHeartbeat: {dnsMode: "none", at: "2026-12-10T12:00:00Z"}} satisfies Pick<
        DeviceSummary,
        "platform" | "status" | "osVersion" | "entitled" | "lastHeartbeat"
    >
    const config = {enabled: true, code: "ABC123"}

    test("returns the profile hostname unless Private DNS is reported", () => {
        expect(privateDnsRecommendation(device, config)).toBe("abc123.dns.nextdns.io")
        expect(privateDnsRecommendation({...device, lastHeartbeat: {...device.lastHeartbeat, dnsMode: "vpn"}}, config)).toBe("abc123.dns.nextdns.io")
        expect(privateDnsRecommendation({...device, lastHeartbeat: {at: device.lastHeartbeat.at}}, config)).toBe("abc123.dns.nextdns.io")
        expect(privateDnsRecommendation({...device, lastHeartbeat: undefined}, config)).toBe("abc123.dns.nextdns.io")
    })

    test("hides the notice for ineligible devices and devices already using Private DNS", () => {
        expect(privateDnsRecommendation(device, {...config, enabled: false})).toBeUndefined()
        expect(privateDnsRecommendation(device, {...config, code: " "})).toBeUndefined()
        expect(privateDnsRecommendation(device, null)).toBeUndefined()
        expect(privateDnsRecommendation({...device, platform: "ios"}, config)).toBeUndefined()
        expect(privateDnsRecommendation({...device, status: "pending"}, config)).toBeUndefined()
        expect(privateDnsRecommendation({...device, lastHeartbeat: {...device.lastHeartbeat, dnsMode: "private_dns"}}, config)).toBeUndefined()
    })

    test("hides the notice for devices the plan does not cover, which never get the NextDNS profile", () => {
        expect(privateDnsRecommendation({...device, entitled: false}, config)).toBeUndefined()
        expect(privateDnsUnsupported({...device, entitled: false, osVersion: "8.1.0"}, config)).toBe(false)
    })

    test("only recommends Private DNS from Android 9, and assumes it when the version is unknown", () => {
        for (const osVersion of ["9", "10", "15", "8.1.0"]) {
            const supported = osVersion !== "8.1.0"
            expect(privateDnsRecommendation({...device, osVersion}, config)).toBe(supported ? "abc123.dns.nextdns.io" : undefined)
            expect(privateDnsUnsupported({...device, osVersion}, config)).toBe(!supported)
        }
        expect(privateDnsRecommendation({...device, osVersion: "8.0.0"}, config)).toBeUndefined()
        expect(privateDnsUnsupported({...device, osVersion: "8.0.0", lastHeartbeat: {...device.lastHeartbeat, dnsMode: "vpn"}}, config)).toBe(true)
        for (const osVersion of [undefined, "", "Tiramisu", "8.1.0 beta"]) {
            expect(privateDnsRecommendation({...device, osVersion}, config)).toBe("abc123.dns.nextdns.io")
            expect(privateDnsUnsupported({...device, osVersion}, config)).toBe(false)
        }
    })

    test("only flags an old Android version when NextDNS should filter the device", () => {
        const old = {...device, osVersion: "8.1.0"}
        expect(privateDnsUnsupported(old, {...config, enabled: false})).toBe(false)
        expect(privateDnsUnsupported({...old, platform: "ios"}, config)).toBe(false)
        expect(privateDnsUnsupported({...old, status: "pending"}, config)).toBe(false)
    })

    test("reads the major Android release defensively", () => {
        expect(androidMajorVersion("8.1.0")).toBe(8)
        expect(androidMajorVersion(" 9 ")).toBe(9)
        expect(androidMajorVersion("Android 8.1")).toBe(8)
        expect(androidMajorVersion("15")).toBe(15)
        expect(androidMajorVersion(undefined)).toBeUndefined()
        expect(androidMajorVersion(null)).toBeUndefined()
        expect(androidMajorVersion("")).toBeUndefined()
        expect(androidMajorVersion("Q")).toBeUndefined()
        expect(androidMajorVersion("0")).toBeUndefined()
        expect(androidMajorVersion("8.1.0 beta")).toBeUndefined()
    })
})

describe("Private DNS alert after disabling NextDNS", () => {
    const disabled = {enabled: false, code: "abc123"}
    const android = {platform: "android"} as const
    const heartbeat = {at: "2026-12-10T12:00:00Z"}
    const privateDnsDevice = {...android, lastHeartbeat: {...heartbeat, dnsMode: "private_dns"}} as const

    test("warns after disabling for every Android device, whatever DNS mode it reported", () => {
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, disabled, [privateDnsDevice])).toBe(true)
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, disabled, [{...android, lastHeartbeat: {...heartbeat, dnsMode: "vpn"}}])).toBe(true)
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, null, [android])).toBe(true)
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, disabled, [{...android, lastHeartbeat: heartbeat}])).toBe(true)
        // "none" only means Private DNS does not match the current profile: a hostname from an earlier profile may still filter.
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, disabled, [{...android, lastHeartbeat: {...heartbeat, dnsMode: "none"}}])).toBe(true)
    })

    test("does not warn without a disable transition or without an Android device", () => {
        expect(shouldWarnAboutPrivateDnsAfterDisable(false, disabled, [privateDnsDevice])).toBe(false)
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, {...disabled, enabled: true}, [privateDnsDevice])).toBe(false)
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, disabled, [])).toBe(false)
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, disabled, [{...privateDnsDevice, platform: "ios"}])).toBe(false)
    })
})
