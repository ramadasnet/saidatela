// Guardian code pauses: a repeated report must not reset the reactivation timer, and codes match RFC 6238.
import {describe, expect, test} from "bun:test"
import {currentGuardianCode, guardianCodeParams, hotp} from "../server/domain/devices/guardian-code"
import {planProtectionDisable} from "../server/domain/devices/protection"
import {resetSettings} from "../server/utils/settings"

// Settings may already be loaded by the imports above, so reload them with the test secret.
process.env.SDT_security_sessionSecret = "test-secret"
resetSettings()

describe("planProtectionDisable", () => {
    const now = new Date("2026-10-04T12:00:00.000Z")
    const paused = {active: false, disabledAt: new Date("2026-10-04T11:50:00.000Z"), disabledBy: "code" as const, reactivateAt: new Date("2026-10-04T12:00:00.000Z")}

    test("the first pause is applied", () => {
        const plan = planProtectionDisable({active: true, disabledAt: null, disabledBy: null, reactivateAt: null}, 10, now)
        expect(plan.apply).toBe(true)
        expect(plan.protection.disabledBy).toBe("code")
        expect(plan.protection.reactivateAt?.toISOString()).toBe("2026-10-04T12:10:00.000Z")
    })

    test("a second report of the same pause keeps the stored timer", () => {
        const plan = planProtectionDisable(paused, 60, now)
        expect(plan.apply).toBe(false)
        expect(plan.protection.reactivateAt).toEqual(paused.reactivateAt)
    })
})

describe("guardian codes", () => {
    const rfcKey = Buffer.from("12345678901234567890123456789012")

    test("match the RFC 6238 SHA-256 vectors", () => {
        expect(hotp(rfcKey, Math.floor(59 / 30), 8)).toBe("46119246")
        expect(hotp(rfcKey, Math.floor(1111111109 / 30), 8)).toBe("68084774")
        expect(hotp(rfcKey, Math.floor(2000000000 / 30), 8)).toBe("90698825")
        expect(hotp(rfcKey, Math.floor(1234567890 / 60), 8)).toBe("16450756")
    })

    test("use a per pairing secret and expire after the tolerance window", () => {
        const params = guardianCodeParams("token-hash-a")!
        expect(params).toMatchObject({digits: 8, periodSeconds: 60, toleranceSteps: 3})
        expect(guardianCodeParams("token-hash-b")!.secret).not.toBe(params.secret)
        expect(guardianCodeParams(null)).toBeNull()

        const now = new Date("2026-10-04T12:00:30.000Z")
        const current = currentGuardianCode("token-hash-a", now)
        expect(current.code).toBe(hotp(Buffer.from(params.secret, "base64url"), Math.floor(now.getTime() / 60_000), 8))
        expect(current.expiresAt).toBe("2026-10-04T12:04:00.000Z")
    })
})
