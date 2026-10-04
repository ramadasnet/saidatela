// Short codes and hashing used for pairing and deactivation.
import {describe, expect, test} from "bun:test"

process.env.SAIDATELA_security_sessionSecret = "test-secret"

const {generateShortCode, hashSecret, hashesMatch, normalizeShortCode} = await import("../server/utils/codes")

describe("short codes", () => {
    test("have the configured length and avoid ambiguous characters", () => {
        for (let i = 0; i < 50; i++) {
            const code = generateShortCode()
            expect(code).toHaveLength(10)
            expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]+$/)
        }
    })

    test("normalize user input", () => {
        expect(normalizeShortCode(" abcd-efgh jk ")).toBe("ABCDEFGHJK")
    })

    test("hashes are deterministic and comparable", async () => {
        const {resetSettings} = await import("../server/utils/settings")
        resetSettings()
        expect(hashSecret("ABC")).toBe(hashSecret("ABC"))
        expect(hashSecret("ABC")).not.toBe(hashSecret("ABD"))
        expect(hashesMatch(hashSecret("ABC"), hashSecret("ABC"))).toBe(true)
        expect(hashesMatch(hashSecret("ABC"), hashSecret("ABD"))).toBe(false)
    })
})
