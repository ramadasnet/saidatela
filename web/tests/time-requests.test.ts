// One-click extra-time request emails and dashboard banners.
import {describe, expect, test} from "bun:test"

process.env.SAIDATELA_security_sessionSecret = "test-secret"

const {timeRequestAlert, timeRequestEmail} = await import("../server/domain/mail/templates")
const {parseSettings} = await import("../server/utils/settings")
const {readFileSync} = await import("node:fs")
const path = (await import("node:path")).default

function loadJson(file: string): Record<string, unknown> {
    const raw = readFileSync(path.join(import.meta.dir, "..", file), "utf8").replace(/^\s*\/\/.*$/gm, "")
    return JSON.parse(raw)
}

describe("time requests", () => {
    test("settings define the request expiry", () => {
        const settings = parseSettings(loadJson("settings.json"))
        expect(settings.screenTime.timeRequestExpiryMinutes).toBeGreaterThan(0)
    })

    test("email carries one-click approve and deny links", () => {
        const email = timeRequestEmail("Lucas", "Pixel 8", 30, "https://app/approve", "https://app/deny", 180)
        expect(email.subject).toContain("Lucas")
        expect(email.subject).toContain("30")
        expect(email.text).toContain("https://app/approve")
        expect(email.text).toContain("https://app/deny")
        expect(email.html).toContain("https://app/approve")
        expect(email.html).toContain("https://app/deny")
    })

    test("dashboard banners cover first and second clicks", () => {
        expect(timeRequestAlert("approved")?.tone).toBe("success")
        expect(timeRequestAlert("denied")?.message).toMatch(/denied/i)
        expect(timeRequestAlert("already-approved")?.message).toMatch(/already approved/i)
        expect(timeRequestAlert("already-denied")?.message).toMatch(/already denied/i)
        expect(timeRequestAlert("expired")?.tone).toBe("error")
        expect(timeRequestAlert("invalid")?.tone).toBe("error")
        expect(timeRequestAlert("something-else")).toBeNull()
        expect(timeRequestAlert(undefined)).toBeNull()
    })
})
