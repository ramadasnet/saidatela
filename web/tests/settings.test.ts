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
        expect(settings.admin.url).toBe("https://admin.saidatela.com")
        expect(settings.database.localPath).toBe("")
        expect(settings.security).toEqual({checkOrigin: true, sessionSecret: ""})
        expect(settings.paddle.environment).toBe("production")
        expect(settings.logging).toEqual({json: true, level: "info", timestamp: false})
    })

    test("the development file opts into local SQLite and sandbox billing", () => {
        const dev = loadJson("settings.development.json")
        expect(dev.database).toEqual({localPath: "data/saidatela.sqlite"})
        expect(dev.paddle).toEqual({environment: "sandbox"})
        expect(dev.logging).toEqual({json: false, level: "debug", timestamp: true})
    })

    test("coerces string values coming from environment variables", () => {
        const raw = loadJson("settings.json") as Record<string, Record<string, unknown>>
        raw.auth!.sessionDays = "14"
        raw.logging!.json = "true"
        raw.screenTime!.extraTimePresets = "10,20"
        const settings = parseSettings(raw)
        expect(settings.auth.sessionDays).toBe(14)
        expect(settings.logging.json).toBe(true)
        expect(settings.screenTime.extraTimePresets).toEqual([10, 20])
    })

    test("defaults the AI model to openrouter/free only on OpenRouter", () => {
        const raw = loadJson("settings.json") as Record<string, Record<string, unknown>>
        expect(parseSettings(raw).ai.model).toBe("openrouter/free")
        raw.ai!.model = "google/gemini-2.5-flash"
        expect(parseSettings(raw).ai.model).toBe("google/gemini-2.5-flash")
        raw.ai = {...raw.ai, baseUrl: "https://api.openai.com/v1", model: ""}
        expect(parseSettings(raw).ai.model).toBe("")
        raw.ai.model = "gpt-5-mini"
        expect(parseSettings(raw).ai.model).toBe("gpt-5-mini")
    })

    test("rejects invalid values", () => {
        const raw = loadJson("settings.json") as Record<string, Record<string, unknown>>
        raw.screenTime!.defaultWindow = {start: "8:00", end: "21:00"}
        expect(() => parseSettings(raw)).toThrow()
    })

    test("environment variables override file settings", () => {
        process.env.SDT_screenTime_extraTimePresets = "20,40"
        resetSettings()
        expect(getSettings().screenTime.extraTimePresets).toEqual([20, 40])
        delete process.env.SDT_screenTime_extraTimePresets
        resetSettings()
    })

    test("SetMeUp loads nested overrides for browser configuration", () => {
        const overrides = {
            SDT_devtools_enabled: "true",
            SDT_mapbox_defaultCenter: "-9.14,38.73",
            SDT_app_timezoneFallbacks: "UTC, Europe/Lisbon"
        }
        const previous = Object.fromEntries(Object.keys(overrides).map((key) => [key, process.env[key]]))
        try {
            Object.assign(process.env, overrides)
            resetSettings()
            const settings = getSettings()
            expect(settings.devtools.enabled).toBe(true)
            expect(settings.mapbox.defaultCenter).toEqual([-9.14, 38.73])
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
    const keys = ["CLOUDFLARE_API_TOKEN", "SDT_mail_password", "SDT_mail_host", "SDT_mail_port", "SDT_mail_user", "SDT_mail_secure", "SDT_database_accountId", "SDT_database_databaseId", "SDT_database_apiToken"] as const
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
        const ids = {SDT_database_accountId: "account-id", SDT_database_databaseId: "database-id"}
        for (const overrides of [ids, {...ids, SDT_mail_password: "", SDT_database_apiToken: ""}, {...ids, SDT_mail_password: " ", SDT_database_apiToken: " "}]) {
            const settings = load(overrides)
            expect(settings.mail.password).toBe("test-shared-token")
            expect(settings.database.apiToken).toBe("test-shared-token")
            expect(env.SDT_mail_password).toBe("SDT_mail_password" in overrides ? overrides.SDT_mail_password : undefined)
            expect(env.SDT_database_apiToken).toBe("SDT_database_apiToken" in overrides ? overrides.SDT_database_apiToken : undefined)
        }
    })

    test("keeps nonempty feature credentials ahead of the shared token", () => {
        const settings = load({SDT_mail_password: "specific-smtp", SDT_database_accountId: "account-id", SDT_database_databaseId: "database-id", SDT_database_apiToken: "specific-d1"})
        expect(settings.mail.password).toBe("specific-smtp")
        expect(settings.database.apiToken).toBe("specific-d1")
    })

    test("does not send the shared token to a changed SMTP transport or configure D1 without both IDs", () => {
        for (const override of [{SDT_mail_host: "smtp.example.com"}, {SDT_mail_port: "587"}, {SDT_mail_user: "custom"}, {SDT_mail_secure: "false"}, {SDT_mail_host: ""}]) {
            expect(load(override).mail.password).toBe("")
        }
        expect(load().database.apiToken).toBe("")
        expect(load({SDT_database_accountId: "account-id"}).database.apiToken).toBe("")
    })
})
