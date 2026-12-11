// Umami must never see pages with secret URL tokens or family data, nor same-site referrers.
import {describe, expect, test} from "bun:test"
import {analyticsReferrer, isTrackedPath} from "../app/utils/analytics"

describe("isTrackedPath", () => {
    test("tracks public pages", () => {
        for (const path of ["/", "/pricing", "/compare/qustodio", "/privacy", "/help", "/dashboarding", "/missing-page"]) {
            expect(isTrackedPath(path)).toBe(true)
        }
    })

    test("skips the dashboard, sign-in, invitations and OAuth consent in any case", () => {
        for (const path of ["/dashboard", "/dashboard/", "/dashboard/children/abc", "/DashBoard/children/abc", "/invite", "/login", "/login/", "/authorize", "/AUTHORIZE"]) {
            expect(isTrackedPath(path)).toBe(false)
        }
    })
})

describe("analyticsReferrer", () => {
    const origin = "https://saidatela.com"

    test("drops same-site referrers, which can hold tokens", () => {
        expect(analyticsReferrer("https://saidatela.com/authorize?request=secret", origin)).toBe("")
        expect(analyticsReferrer("https://saidatela.com/invite?token=secret", origin)).toBe("")
    })

    test("keeps only the origin of external referrers", () => {
        expect(analyticsReferrer("https://www.google.com/search?q=parental+control", origin)).toBe("https://www.google.com/")
    })

    test("ignores empty or invalid referrers", () => {
        expect(analyticsReferrer("", origin)).toBe("")
        expect(analyticsReferrer("not a url", origin)).toBe("")
    })
})
