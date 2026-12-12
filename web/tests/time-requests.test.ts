// One-click extra-time request emails and dashboard banners.
import {describe, expect, test} from "bun:test"

process.env.SDT_security_sessionSecret = "test-secret"

const {inviteEmail, magicLinkEmail, timeRequestEmail} = await import("../server/domain/mail/templates")
const {planTimeRequestDecision, timeRequestExpiryClause} = await import("../server/domain/time-requests/requests")
const {parseSettings} = await import("../server/utils/settings")
const {readFileSync} = await import("node:fs")
const path = (await import("node:path")).default

function loadJson(file: string): Record<string, unknown> {
    const raw = readFileSync(path.join(import.meta.dir, "..", file), "utf8").replace(/^\s*\/\/.*$/gm, "")
    return JSON.parse(raw)
}

describe("time requests", () => {
    const dashboardUrl = "https://app/dashboard/children/child-id?tab=time"

    test("settings define the request expiry", () => {
        const settings = parseSettings(loadJson("settings.json"))
        expect(settings.screenTime.timeRequestExpiryMinutes).toBeGreaterThan(0)
    })

    test("email keeps the one-click buttons and links to the child dashboard below them", () => {
        const email = timeRequestEmail("Lucas", "Pixel 8", 30, "https://app/approve", "https://app/deny", dashboardUrl, 180)
        expect(email.subject).toContain("Lucas")
        expect(email.subject).toContain("30")
        expect(email.text).toContain("https://app/approve")
        expect(email.text).toContain("https://app/deny")
        expect(email.text).toContain("links below")
        expect(email.text).not.toContain("buttons below")
        expect(email.html).toContain("buttons below")
        expect(email.html).toContain("https://app/approve")
        expect(email.html).toContain("https://app/deny")
        expect(email.text).toContain(dashboardUrl)
        expect(email.html.match(/href="[^"]+"/g)).toEqual(['href="https://app/approve"', 'href="https://app/deny"', `href="${dashboardUrl}"`])
        expect(email.html).not.toContain("Approve (30 min):")
        expect(email.html).not.toContain("Deny: https://app/deny")
    })

    test("email is localized and escapes names", () => {
        const email = timeRequestEmail("<b>Lia</b>", "", 15, "https://app/approve", "https://app/deny", dashboardUrl, 60, "de")
        expect(email.subject).toContain("15")
        expect(email.html).toContain('lang="de"')
        expect(email.html).toContain("&lt;b&gt;Lia&lt;/b&gt;")
        expect(email.html).not.toContain("<b>Lia</b>")
        expect(email.text).toContain("<b>Lia</b>")
        expect(email.text).toContain("Links unten")
        expect(email.text).not.toContain("Buttons unten")
    })

    test.each([
        ["en", "This email was sent by Saidatela."],
        ["de", "Diese E-Mail wurde von Saidatela gesendet."],
        ["pt-BR", "Este e-mail foi enviado pelo Saidatela."]
    ] as const)("all transactional emails end with the localized attribution in %s", (locale, footer) => {
        for (const email of [magicLinkEmail("https://app/login", 10, locale), inviteEmail("https://app/invite", "Ana", "Family", locale), timeRequestEmail("Lia", "", 15, "https://app/approve", "https://app/deny", dashboardUrl, 60, locale)]) {
            expect(email.text.endsWith(`\n\n${footer}`)).toBe(true)
            expect(email.html.endsWith(`${footer}</p>\n</div></body></html>`)).toBe(true)
        }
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
        // The stored filter has to match that future date. A less-than comparison would not, and the decision loop would spin.
        expect(timeRequestExpiryClause(today, now)).toEqual({expiresAtLte: now, dateNot: today})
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
