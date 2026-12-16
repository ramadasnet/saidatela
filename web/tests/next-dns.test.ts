import {describe, expect, test} from "bun:test"
import {privateDnsRecommendation, shouldWarnAboutPrivateDnsAfterDisable} from "../shared/next-dns"
import type {DeviceSummary} from "../shared/types/api"

describe("Android Private DNS recommendation", () => {
    const device = {platform: "android", status: "active", lastHeartbeat: {dnsMode: "none", at: "2026-12-10T12:00:00Z"}} satisfies Pick<DeviceSummary, "platform" | "status" | "lastHeartbeat">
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
})

describe("Private DNS alert after disabling NextDNS", () => {
    const disabled = {enabled: false, code: "abc123"}
    const android = {platform: "android"} as const
    const heartbeat = {at: "2026-12-10T12:00:00Z"}
    const privateDnsDevice = {...android, lastHeartbeat: {...heartbeat, dnsMode: "private_dns"}} as const

    test("warns after disabling for an Android device using Private DNS, the legacy tunnel or an unknown DNS mode", () => {
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, disabled, [privateDnsDevice])).toBe(true)
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, disabled, [{...android, lastHeartbeat: {...heartbeat, dnsMode: "vpn"}}])).toBe(true)
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, null, [android])).toBe(true)
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, disabled, [{...android, lastHeartbeat: heartbeat}])).toBe(true)
    })

    test("does not warn without a disable transition or if no Android device has DNS filtering", () => {
        expect(shouldWarnAboutPrivateDnsAfterDisable(false, disabled, [privateDnsDevice])).toBe(false)
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, {...disabled, enabled: true}, [privateDnsDevice])).toBe(false)
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, disabled, [])).toBe(false)
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, disabled, [{...privateDnsDevice, platform: "ios"}])).toBe(false)
        expect(shouldWarnAboutPrivateDnsAfterDisable(true, disabled, [{...android, lastHeartbeat: {...heartbeat, dnsMode: "none"}}])).toBe(false)
    })
})
