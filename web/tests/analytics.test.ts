// Umami must never see pages with secret URL tokens, real dashboard paths, IDs or titles, nor same-site referrers.
import {describe, expect, test} from "bun:test"
import {analyticsPageview, analyticsReferrer, dashboardSection, isPublicPath} from "../app/utils/analytics"

describe("isPublicPath", () => {
    test("accepts public pages", () => {
        for (const path of ["/", "/pricing", "/compare/qustodio", "/privacy", "/help", "/dashboarding", "/missing-page"]) {
            expect(isPublicPath(path)).toBe(true)
        }
    })

    test("rejects the dashboard, sign-in, invitations and OAuth consent in any case", () => {
        for (const path of ["/dashboard", "/dashboard/", "/dashboard/children/abc", "/DashBoard/children/abc", "/invite", "/login", "/login/", "/authorize", "/AUTHORIZE"]) {
            expect(isPublicPath(path)).toBe(false)
        }
    })
})

describe("dashboardSection", () => {
    test("maps every dashboard page to its route pattern and a fixed title", () => {
        expect(dashboardSection("/dashboard")).toEqual({url: "/dashboard", title: "Dashboard"})
        expect(dashboardSection("/dashboard/")).toEqual({url: "/dashboard", title: "Dashboard"})
        expect(dashboardSection("/dashboard/account")).toEqual({url: "/dashboard/account", title: "Dashboard – Account"})
        expect(dashboardSection("/dashboard/app-settings")).toEqual({url: "/dashboard/app-settings", title: "Dashboard – App settings"})
        expect(dashboardSection("/dashboard/family")).toEqual({url: "/dashboard/family", title: "Dashboard – Family"})
        expect(dashboardSection("/Dashboard/Map/")).toEqual({url: "/dashboard/map", title: "Dashboard – Map"})
        expect(dashboardSection("/dashboard/notifications")).toEqual({url: "/dashboard/notifications", title: "Dashboard – Notifications"})
        expect(dashboardSection("/dashboard/timeline")).toEqual({url: "/dashboard/timeline", title: "Dashboard – Timeline"})
    })

    test("replaces child IDs with the [id] placeholder", () => {
        expect(dashboardSection("/dashboard/children/0f8a2c41-7c1e-4b5d-9e2a-3c4d5e6f7a8b")).toEqual({url: "/dashboard/children/[id]", title: "Dashboard – Child"})
        expect(dashboardSection("/dashboard/children/ABC/")).toEqual({url: "/dashboard/children/[id]", title: "Dashboard – Child"})
    })

    test("reports unknown dashboard paths generically, never the raw path", () => {
        for (const path of ["/dashboard/children", "/dashboard/children/abc/edit", "/dashboard/secret-token-123", "/dashboard//children/abc"]) {
            expect(dashboardSection(path)).toEqual({url: "/dashboard/[other]", title: "Dashboard – Other"})
        }
    })

    test("ignores pages outside the dashboard", () => {
        for (const path of ["/", "/dashboarding", "/pricing", "/login"]) expect(dashboardSection(path)).toBeUndefined()
    })
})

describe("analyticsPageview", () => {
    const origin = "https://saidatela.com"
    const visit = (path: string, previousPath?: string) => analyticsPageview({path, previousPath, title: "Lia – Saidatela", referrer: "https://www.google.com/search?q=lia", origin})

    test("public landing pages send the path, title and external referrer origin", () => {
        expect(visit("/pricing")).toEqual({url: "/pricing", title: "Lia – Saidatela", referrer: "https://www.google.com/"})
    })

    test("public pages reached from a public page keep the title but drop the referrer", () => {
        expect(visit("/help", "/pricing")).toEqual({url: "/help", title: "Lia – Saidatela", referrer: ""})
    })

    test("public pages reached from the dashboard or an excluded page send no title or referrer", () => {
        for (const previous of ["/dashboard/children/abc", "/login", "/invite", "/authorize"]) {
            expect(visit("/pricing", previous)).toEqual({url: "/pricing", title: "", referrer: ""})
        }
    })

    test("dashboard pages send only the section, with no referrer, even on landing", () => {
        expect(visit("/dashboard/children/abc")).toEqual({url: "/dashboard/children/[id]", title: "Dashboard – Child", referrer: ""})
        expect(visit("/dashboard/map", "/pricing")).toEqual({url: "/dashboard/map", title: "Dashboard – Map", referrer: ""})
        expect(visit("/dashboard/whatever", "/dashboard")).toEqual({url: "/dashboard/[other]", title: "Dashboard – Other", referrer: ""})
    })

    test("sign-in, invitations and OAuth consent are never reported", () => {
        for (const path of ["/login", "/invite", "/authorize", "/Login/"]) {
            expect(visit(path)).toBeUndefined()
            expect(visit(path, "/pricing")).toBeUndefined()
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
