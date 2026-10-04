// One-click extra-time request emails and dashboard banners.
import {describe, expect, test} from "bun:test"

process.env.SAIDATELA_security_sessionSecret = "test-secret"

const {timeRequestAlert, timeRequestEmail} = await import("../server/domain/mail/templates")
const {planTimeRequestDecision, timeRequestExpiryClause} = await import("../server/domain/time-requests/requests")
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

describe("decision state machine", () => {
    // Pure planner driving decide-once semantics; see planTimeRequestDecision.
    const now = new Date("2026-09-16T19:00:00.000Z")
    const today = "2026-09-16"
    const request = (status: "pending" | "approved" | "denied" | "expired", overrides: {expiresAt?: Date; date?: string} = {}) => ({
        status,
        date: overrides.date ?? today,
        expiresAt: overrides.expiresAt ?? new Date("2026-09-16T22:00:00.000Z")
    })

    test("a pending request is decided exactly once", () => {
        expect(planTimeRequestDecision(request("pending"), "approve", now, today)).toMatchObject({action: "decide", status: "approved", redirect: "approved"})
        expect(planTimeRequestDecision(request("pending"), "deny", now, today)).toMatchObject({action: "decide", status: "denied", redirect: "denied"})
    })

    test("later clicks only report the earlier outcome", () => {
        expect(planTimeRequestDecision(request("approved"), "deny", now, today)).toMatchObject({action: "repair", redirect: "already-approved"})
        expect(planTimeRequestDecision(request("denied"), "approve", now, today)).toMatchObject({action: "none", redirect: "already-denied"})
        // No decided state ever transitions again.
        for (const status of ["approved", "denied", "expired"] as const) {
            for (const decision of ["approve", "deny"] as const) {
                expect(planTimeRequestDecision(request(status), decision, now, today).action).not.toBe("decide")
            }
        }
    })

    test("an expired TTL request is expired, not decided", () => {
        const plan = planTimeRequestDecision(request("pending", {expiresAt: new Date("2026-09-16T18:00:00.000Z")}), "approve", now, today)
        expect(plan).toMatchObject({action: "expire", redirect: "expired"})
    })

    test("requests expire at the family day rollover", () => {
        const plan = planTimeRequestDecision(request("pending", {date: "2026-09-15"}), "approve", now, today)
        expect(plan).toMatchObject({action: "expire", redirect: "expired"})
    })

    test("a timezone change that leaves a future request date still expires it", () => {
        const plan = planTimeRequestDecision(request("pending", {date: "2026-09-17"}), "approve", now, today)
        expect(plan).toMatchObject({action: "expire", redirect: "expired"})
        // The stored filter has to match that future date. `$lt` would not, and the decision loop would spin.
        expect(timeRequestExpiryClause(today, now)).toEqual({$or: [{expiresAt: {$lte: now}}, {date: {$ne: today}}]})
    })

    test("already expired requests are left alone", () => {
        expect(planTimeRequestDecision(request("expired"), "approve", now, today)).toMatchObject({action: "none", redirect: "expired"})
    })

    test("the approved retry path re-runs the idempotent grant emission", () => {
        // A crash between the approval write and the grant must be repairable by a later click:
        // the plan keeps offering the repair regardless of the decision the retry carries.
        expect(planTimeRequestDecision(request("approved"), "approve", now, today).action).toBe("repair")
        expect(planTimeRequestDecision(request("approved"), "deny", now, today).action).toBe("repair")
    })
})
