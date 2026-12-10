// Admin site URL derivation, the staff allow list and the Google client fallback.
import {describe, expect, test} from "bun:test"
import {getSettings, type Settings} from "../../web/server/utils/settings"
import {adminGoogleClient, adminUrl, isAllowedAdmin} from "../server/utils/config"

function settings(overrides: {adminUrl?: string; appUrl?: string; allowedEmails?: string[]; googleClientId?: string; authGoogleClientId?: string} = {}): Settings {
    const base = getSettings()
    return {
        ...base,
        admin: {
            ...base.admin,
            url: overrides.adminUrl ?? base.admin.url,
            allowedEmails: overrides.allowedEmails ?? base.admin.allowedEmails,
            google: {clientId: overrides.googleClientId ?? "", clientSecret: overrides.googleClientId ? "secret" : ""}
        },
        app: {...base.app, url: overrides.appUrl ?? base.app.url},
        auth: {...base.auth, google: {clientId: overrides.authGoogleClientId ?? "", clientSecret: overrides.authGoogleClientId ? "secret" : ""}}
    }
}

describe("adminUrl", () => {
    test("an explicit admin.url wins over app.url", () => {
        expect(adminUrl(settings({adminUrl: "https://staff.example.com", appUrl: "http://localhost:3010"}))).toBe("https://staff.example.com")
    })

    test("localhost and 127.0.0.1 app URLs use port 3011", () => {
        expect(adminUrl(settings({adminUrl: "", appUrl: "http://localhost:3010"}))).toBe("http://localhost:3011")
        expect(adminUrl(settings({adminUrl: "", appUrl: "http://127.0.0.1:3010"}))).toBe("http://127.0.0.1:3011")
    })

    test("a hosted app URL gains the -admin subdomain", () => {
        expect(adminUrl(settings({adminUrl: "", appUrl: "https://dev.example.com"}))).toBe("https://dev-admin.example.com")
    })

    test("an apex app URL without an explicit admin.url returns empty", () => {
        expect(adminUrl(settings({adminUrl: "", appUrl: "https://example.com"}))).toBe("")
    })
})

describe("isAllowedAdmin", () => {
    const list = settings({allowedEmails: ["alice@example.com"]})

    test("unverified addresses are never admins", () => {
        expect(isAllowedAdmin("alice@example.com", false, list)).toBe(false)
    })

    test("mixed case and surrounding whitespace match a lowercase list entry", () => {
        expect(isAllowedAdmin("  Alice@Example.com  ", true, list)).toBe(true)
    })

    test("addresses not on the list are denied", () => {
        expect(isAllowedAdmin("mallory@example.com", true, list)).toBe(false)
    })

    test("an empty list denies everyone", () => {
        expect(isAllowedAdmin("alice@example.com", true, settings({allowedEmails: []}))).toBe(false)
    })
})

describe("adminGoogleClient", () => {
    test("falls back to auth.google when admin.google.clientId is empty", () => {
        const client = adminGoogleClient(settings({googleClientId: "", authGoogleClientId: "parents-client"}))
        expect(client.clientId).toBe("parents-client")
    })

    test("prefers the admin client when configured", () => {
        const client = adminGoogleClient(settings({googleClientId: "admin-client", authGoogleClientId: "parents-client"}))
        expect(client.clientId).toBe("admin-client")
    })
})
