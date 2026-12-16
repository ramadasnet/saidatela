// Serialization helpers for devices and installed apps.
import {describe, expect, test} from "bun:test"
import {appsWithPolicy} from "../app/utils/app-policies"
import {mergeInstalledApps} from "../server/domain/children/serialize"
import {isDeviceOnline, serializeDevice, serializeProtection} from "../server/domain/devices/serialize"
import type {DeviceDocument} from "../shared/types/domain"

function device(overrides: Partial<DeviceDocument>): DeviceDocument {
    const now = new Date()
    return {
        familyId: "family",
        childId: "child",
        name: "Test",
        platform: "android",
        status: "active",
        protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
        apps: [],
        createdAt: now,
        updatedAt: now,
        ...overrides
    }
}

describe("serializeProtection", () => {
    test("shows an expired pause as active again", () => {
        const now = new Date("2026-09-16T12:00:00.000Z")
        const paused = {active: false, disabledAt: new Date("2026-09-16T11:00:00.000Z"), disabledBy: "code" as const, reactivateAt: new Date("2026-09-16T11:10:00.000Z")}
        expect(serializeProtection(paused, now).active).toBe(true)
        const stillPaused = {...paused, reactivateAt: new Date("2026-09-16T12:10:00.000Z")}
        expect(serializeProtection(stillPaused, now)).toEqual({active: false, disabledAt: "2026-09-16T11:00:00.000Z", disabledBy: "code", reactivateAt: "2026-09-16T12:10:00.000Z"})
    })
})

describe("isDeviceOnline", () => {
    test("depends on the last heartbeat and the configured window", () => {
        const now = new Date("2026-09-16T12:00:00.000Z")
        expect(isDeviceOnline(device({lastSeenAt: new Date("2026-09-16T11:50:00.000Z")}), now)).toBe(true)
        expect(isDeviceOnline(device({lastSeenAt: new Date("2026-09-16T11:00:00.000Z")}), now)).toBe(false)
        expect(isDeviceOnline(device({status: "pending"}), now)).toBe(false)
    })
})

describe("serializeDevice", () => {
    test("keeps the reported missing permissions in the heartbeat view", () => {
        const at = new Date("2026-09-16T12:00:00.000Z")
        const summary = serializeDevice(device({lastHeartbeat: {missingPermissions: ["accessibility", "notifications"], at}}) as never)
        expect(summary.lastHeartbeat?.missingPermissions).toEqual(["accessibility", "notifications"])
        expect(summary.lastHeartbeat?.at).toBe(at.toISOString())
    })

    test("reports plan coverage only for paired devices", () => {
        expect(serializeDevice(device({}) as never).entitled).toBe(true)
        expect(serializeDevice(device({}) as never, undefined, new Date(), false).entitled).toBe(false)
        expect(serializeDevice(device({status: "pending"}) as never).entitled).toBe(false)
    })
})

describe("mergeInstalledApps", () => {
    test("after an inventory replacement, only uninstalled apps with enforced policies remain", () => {
        const inventory = mergeInstalledApps([device({apps: [{appId: "current", name: "Current"}]})])
        const rules = [
            {appId: "removed-default", policy: "default"},
            {appId: "removed-allowed", policy: "allow_always"},
            {appId: "removed-blocked", policy: "block"}
        ] as const
        expect(appsWithPolicy(inventory, [...rules])).toEqual([
            {appId: "current", name: "Current", platforms: ["android"]},
            {appId: "removed-allowed", name: "removed-allowed", platforms: []},
            {appId: "removed-blocked", name: "removed-blocked", platforms: []}
        ])
    })

    test("merges apps across devices and platforms", () => {
        const apps = mergeInstalledApps([
            device({
                apps: [
                    {appId: "com.whatsapp", name: "WhatsApp"},
                    {appId: "com.b", name: "B"}
                ]
            }),
            device({platform: "ios", apps: [{appId: "com.whatsapp", name: "WhatsApp"}]}),
            device({platform: "windows", apps: [{appId: "chrome.exe", name: "Chrome"}]})
        ])
        expect(apps).toEqual([
            {appId: "com.b", name: "B", platforms: ["android"]},
            {appId: "chrome.exe", name: "Chrome", platforms: ["windows"]},
            {appId: "com.whatsapp", name: "WhatsApp", platforms: ["android", "ios"]}
        ])
    })
})
