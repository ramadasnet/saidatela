// Settings validation and environment coercion.
import {afterEach, describe, expect, test} from "bun:test"
import {readFileSync} from "node:fs"
import path from "node:path"
import {getSettings, parseSettings, resetSettings} from "../server/utils/settings"

// Strip the // comments so the shipped JSON5-ish files can be parsed here.
function loadJson(file: string): Record<string, unknown> {
    const raw = readFileSync(path.join(import.meta.dir, "..", file), "utf8").replace(/^\s*\/\/.*$/gm, "")
    return JSON.parse(raw)
}

describe("parseSettings", () => {
    test("the default settings file is valid", () => {
        const settings = parseSettings(loadJson("settings.json"))
        expect(settings.plans.plus.priceEur).toBe(39)
        expect(settings.plans.max.priceEur).toBe(59)
        expect(settings.plans.free.customSchedules).toBe(false)
        expect(settings.screenTime.extraTimePresets).toEqual([10, 20, 30, 45, 60])
        expect(settings.app.url).toBe("https://saidatela.com")
        expect(settings.app.support.email).toBe("info@saidatela.com")
        expect(settings.app.analytics.umami).toEqual({scriptUrl: "https://todeolho.ramadas.net/script.js", websiteId: "7dff42c6-7d73-497a-96c6-5ac18b9e0628"})
        expect(settings.mail.from).toBe("Saidatela <info@saidatela.com>")
        expect(settings.mail.noreplyFrom).toBe("")
        expect(settings.admin.url).toBe("")
        expect(settings.database.sqlite.path).toBe("")
        expect(settings.security).toEqual({checkOrigin: true, sessionSecret: ""})
        expect(settings.stripe).toEqual({secretKey: "", webhookSecret: ""})
        expect(settings.logging).toEqual({json: true, level: "info", timestamp: false})
    })

    test("the development file opts into local SQLite", () => {
        const dev = loadJson("settings.development.json")
        expect(dev.app).toEqual({analytics: {umami: {websiteId: ""}}, url: "http://localhost:3010"})
        expect(dev.database).toEqual({sqlite: {path: "data/saidatela.sqlite"}})
        expect(dev.logging).toEqual({json: false, level: "debug", timestamp: true})
        expect(dev.security).toEqual({sessionSecret: "development-only-secret-change-me", checkOrigin: false})
    })

    test("coerces string values coming from environment variables", () => {
        const raw = loadJson("settings.json") as Record<string, Record<string, unknown>>
        raw.auth!.session = {...(raw.auth!.session as object), days: "14"}
        raw.logging!.json = "true"
        raw.screenTime!.extraTimePresets = "10,20"
        const settings = parseSettings(raw)
        expect(settings.auth.session.days).toBe(14)
        expect(settings.logging.json).toBe(true)
        expect(settings.screenTime.extraTimePresets).toEqual([10, 20])
    })

    test("defaults the AI model to openrouter/free only on OpenRouter", () => {
        const raw = loadJson("settings.json") as Record<string, Record<string, unknown>>
        expect(parseSettings(raw).ai.provider.model).toBe("openrouter/free")
        const provider = raw.ai!.provider as Record<string, unknown>
        provider.model = "google/gemini-2.5-flash"
        expect(parseSettings(raw).ai.provider.model).toBe("google/gemini-2.5-flash")
        Object.assign(provider, {baseUrl: "https://api.openai.com/v1", model: ""})
        expect(parseSettings(raw).ai.provider.model).toBe("")
        provider.model = "gpt-5-mini"
        expect(parseSettings(raw).ai.provider.model).toBe("gpt-5-mini")
    })

    test("rejects invalid values", () => {
        const raw = loadJson("settings.json") as Record<string, Record<string, unknown>>
        raw.screenTime!.defaults = {...(raw.screenTime!.defaults as object), window: {start: "8:00", end: "21:00"}}
        expect(() => parseSettings(raw)).toThrow()
    })

    test("accepts only the selectable timeline retention windows as plan caps", () => {
        const raw = loadJson("settings.json") as Record<string, Record<string, Record<string, unknown>>>
        raw.plans!.plus = {...raw.plans!.plus, timelineRetentionDays: "30"}
        expect(parseSettings(raw).plans.plus.timelineRetentionDays).toBe(30)
        for (const days of [60, 3, 0]) {
            raw.plans!.plus = {...raw.plans!.plus, timelineRetentionDays: days}
            expect(() => parseSettings(raw)).toThrow()
        }
    })

    test("accepts only an empty, mailto: or https:// Web Push subject", () => {
        const raw = loadJson("settings.json") as Record<string, Record<string, unknown>>
        for (const subject of ["", "mailto:info@example.com", "https://saidatela.com"]) {
            raw.webPush = {...raw.webPush, subject}
            expect(parseSettings(raw).webPush.subject).toBe(subject)
        }
        for (const subject of ["info@example.com", "http://saidatela.com", "mailto:"]) {
            raw.webPush = {...raw.webPush, subject}
            expect(() => parseSettings(raw)).toThrow()
        }
    })

    test("environment variables override file settings", () => {
        process.env.SDT_screenTime_extraTimePresets = "20,40"
        resetSettings()
        expect(getSettings().screenTime.extraTimePresets).toEqual([20, 40])
        process.env.SDT_screenTime_extraTimePresets = "15"
        resetSettings()
        expect(getSettings().screenTime.extraTimePresets).toEqual([15])
        delete process.env.SDT_screenTime_extraTimePresets
        resetSettings()
    })

    test("uses nested provider and D1 env names, not their previous flat names", () => {
        const overrides = {
            SDT_ai_baseUrl: "https://legacy.example.test/v1",
            SDT_ai_provider_baseUrl: "https://provider.example.test/v1",
            SDT_database_apiToken: "legacy-d1-token"
        }
        const previous = Object.fromEntries(Object.keys(overrides).map((key) => [key, process.env[key]]))
        try {
            Object.assign(process.env, overrides)
            resetSettings()
            expect(getSettings().ai.provider.baseUrl).toBe(overrides.SDT_ai_provider_baseUrl)
            expect(getSettings().database.d1.apiToken).not.toBe(overrides.SDT_database_apiToken)
            delete process.env.SDT_ai_provider_baseUrl
            resetSettings()
            expect(getSettings().ai.provider.baseUrl).toBe("https://openrouter.ai/api/v1")
        } finally {
            for (const [key, value] of Object.entries(previous)) {
                if (value === undefined) delete process.env[key]
                else process.env[key] = value
            }
            resetSettings()
        }
    })

    test("SetMeUp loads nested overrides for browser configuration", () => {
        const overrides = {
            SDT_devtools_enabled: "true",
            SDT_mapbox_defaultCenter: "-9.14,38.73",
            SDT_mapbox_token: "mapbox-browser-test",
            SDT_mapbox_serverToken: "mapbox-server-test",
            SDT_app_timezoneFallbacks: "UTC, Europe/Lisbon"
        }
        const previous = Object.fromEntries(Object.keys(overrides).map((key) => [key, process.env[key]]))
        try {
            Object.assign(process.env, overrides)
            resetSettings()
            const settings = getSettings()
            expect(settings.devtools.enabled).toBe(true)
            expect(settings.mapbox.defaultCenter).toEqual([-9.14, 38.73])
            expect(settings.mapbox.token).toBe("mapbox-browser-test")
            expect(settings.mapbox.serverToken).toBe("mapbox-server-test")
            expect(settings.app.timezoneFallbacks).toEqual(["UTC", "Europe/Lisbon"])
        } finally {
            for (const [key, value] of Object.entries(previous)) {
                if (value === undefined) delete process.env[key]
                else process.env[key] = value
            }
            resetSettings()
        }
    })
})

describe("Cloudflare credential fallback", () => {
    const env = process.env
    const keys = ["CLOUDFLARE_API_TOKEN", "SDT_mail_password", "SDT_mail_host", "SDT_mail_port", "SDT_mail_user", "SDT_mail_secure", "SDT_database_d1_accountId", "SDT_database_d1_databaseId", "SDT_database_d1_apiToken"] as const
    const original = Object.fromEntries(keys.map((key) => [key, env[key]]))

    afterEach(() => {
        for (const key of keys) {
            const value = original[key]
            if (value === undefined) delete env[key]
            else env[key] = value
        }
        resetSettings()
    })

    function load(overrides: Partial<Record<(typeof keys)[number], string>> = {}) {
        for (const key of keys) delete env[key]
        Object.assign(env, {CLOUDFLARE_API_TOKEN: "test-shared-token", ...overrides})
        resetSettings()
        return getSettings()
    }

    test("uses the shared token for default SMTP and configured D1 when specific credentials are absent or blank", () => {
        const ids = {SDT_database_d1_accountId: "account-id", SDT_database_d1_databaseId: "database-id"}
        for (const overrides of [ids, {...ids, SDT_mail_password: "", SDT_database_d1_apiToken: ""}, {...ids, SDT_mail_password: " ", SDT_database_d1_apiToken: " "}]) {
            const settings = load(overrides)
            expect(settings.mail.password).toBe("test-shared-token")
            expect(settings.database.d1.apiToken).toBe("test-shared-token")
            expect(env.SDT_mail_password).toBe("SDT_mail_password" in overrides ? overrides.SDT_mail_password : undefined)
            expect(env.SDT_database_d1_apiToken).toBe("SDT_database_d1_apiToken" in overrides ? overrides.SDT_database_d1_apiToken : undefined)
        }
    })

    test("keeps nonempty feature credentials ahead of the shared token", () => {
        const settings = load({SDT_mail_password: "specific-smtp", SDT_database_d1_accountId: "account-id", SDT_database_d1_databaseId: "database-id", SDT_database_d1_apiToken: "specific-d1"})
        expect(settings.mail.password).toBe("specific-smtp")
        expect(settings.database.d1.apiToken).toBe("specific-d1")
    })

    test("does not send the shared token to a changed SMTP transport or configure D1 without both IDs", () => {
        for (const override of [{SDT_mail_host: "smtp.example.com"}, {SDT_mail_port: "587"}, {SDT_mail_user: "custom"}, {SDT_mail_secure: "false"}, {SDT_mail_host: ""}]) {
            expect(load(override).mail.password).toBe("")
        }
        expect(load().database.d1.apiToken).toBe("")
        expect(load({SDT_database_d1_accountId: "account-id"}).database.d1.apiToken).toBe("")
    })
})
