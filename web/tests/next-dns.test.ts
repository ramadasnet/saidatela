import {describe, expect, test} from "bun:test"
import {privateDnsRecommendation} from "../shared/next-dns"
import type {DeviceSummary} from "../shared/types/api"

describe("Android Private DNS recommendation", () => {
    const device = {platform: "android", status: "active", lastHeartbeat: {dnsMode: "vpn", at: "2026-12-10T12:00:00Z"}} satisfies Pick<DeviceSummary, "platform" | "status" | "lastHeartbeat">
    const config = {enabled: true, code: "ABC123"}

    test("returns the profile hostname for a device using the fallback", () => {
        expect(privateDnsRecommendation(device, config)).toBe("abc123.dns.nextdns.io")
    })

    test("hides the notice when the integration or tunnel is not in use", () => {
        expect(privateDnsRecommendation(device, {...config, enabled: false})).toBeUndefined()
        expect(privateDnsRecommendation(device, null)).toBeUndefined()
        expect(privateDnsRecommendation({...device, platform: "ios"}, config)).toBeUndefined()
        expect(privateDnsRecommendation({...device, lastHeartbeat: {...device.lastHeartbeat, dnsMode: "private_dns"}}, config)).toBeUndefined()
        expect(privateDnsRecommendation({...device, lastHeartbeat: {...device.lastHeartbeat, dnsMode: "none"}}, config)).toBeUndefined()
        expect(privateDnsRecommendation({...device, lastHeartbeat: undefined}, config)).toBeUndefined()
    })
})
