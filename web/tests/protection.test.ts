// A repeated pause report must not reset the reactivation timer.
import {describe, expect, test} from "bun:test"
import {planProtectionDisable} from "../server/domain/devices/protection"

process.env.SAIDATELA_security_sessionSecret = "test-secret"

describe("planProtectionDisable", () => {
    const now = new Date("2026-10-04T12:00:00.000Z")
    const paused = {active: false, disabledAt: new Date("2026-10-04T11:50:00.000Z"), disabledBy: "pin" as const, reactivateAt: new Date("2026-10-04T12:00:00.000Z")}

    test("the first pause is applied", () => {
        const plan = planProtectionDisable({active: true, disabledAt: null, disabledBy: null, reactivateAt: null}, "pin", 10, now)
        expect(plan.apply).toBe(true)
        expect(plan.protection.reactivateAt?.toISOString()).toBe("2026-10-04T12:10:00.000Z")
    })

    test("a second report of the same pause keeps the stored timer", () => {
        const plan = planProtectionDisable(paused, "pin", 60, now)
        expect(plan.apply).toBe(false)
        expect(plan.protection.reactivateAt).toEqual(paused.reactivateAt)
    })

    test("a different method still replaces the pause", () => {
        const plan = planProtectionDisable(paused, "code", 60, now)
        expect(plan.apply).toBe(true)
        expect(plan.protection.disabledBy).toBe("code")
    })
})
