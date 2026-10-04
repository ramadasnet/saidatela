// The device state revision must move when the effective config changes.
import {describe, expect, test} from "bun:test"
import {deviceStateRevision} from "../server/domain/devices/state"

process.env.SAIDATELA_security_sessionSecret = "test-secret"

describe("deviceStateRevision", () => {
    const child = new Date("2026-10-04T10:00:00.000Z")
    const device = new Date("2026-10-04T11:00:00.000Z")
    const usage = new Date("2026-10-04T09:00:00.000Z")

    test("includes the family update time", () => {
        const family = new Date("2026-10-04T12:00:00.000Z")
        expect(deviceStateRevision(child, device, family, usage, []).toISOString()).toBe(family.toISOString())
    })

    test("a later command still wins", () => {
        const family = new Date("2026-10-04T12:00:00.000Z")
        const revision = deviceStateRevision(child, device, family, usage, ["2026-10-04T13:00:00.000Z"])
        expect(revision.toISOString()).toBe("2026-10-04T13:00:00.000Z")
    })
})
