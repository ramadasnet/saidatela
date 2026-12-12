import {expect, test} from "bun:test"
import {createApp, eventHandler, toWebHandler} from "h3"
import {mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import path from "node:path"
import {closeDatabase} from "../../web/server/data/sql"
import {getSettings, resetSettings} from "../../web/server/utils/settings"
import {getSettingsView, updateSettings} from "../server/utils/settings"
import {ensureAdminSchema} from "../server/utils/store"
import type {SettingsUpdateResponse} from "../shared/contracts"

test("settings save persists to Infisical but leaves the running settings unchanged", async () => {
    const key = "mail_host"
    const senderKey = "mail_noreplyFrom"
    const aiKey = "ai_provider_baseUrl"
    const dir = mkdtempSync(path.join(tmpdir(), "saidatela-admin-settings-"))
    const previous = {
        SDT_INFISICAL_CLIENT_ID: process.env.SDT_INFISICAL_CLIENT_ID,
        SDT_INFISICAL_CLIENT_SECRET: process.env.SDT_INFISICAL_CLIENT_SECRET,
        SDT_INFISICAL_PROJECT_ID: process.env.SDT_INFISICAL_PROJECT_ID,
        SDT_INFISICAL_SITE_URL: process.env.SDT_INFISICAL_SITE_URL,
        SDT_database_sqlite_path: process.env.SDT_database_sqlite_path,
        SDT_security_sessionSecret: process.env.SDT_security_sessionSecret,
        // Ambient overrides of the Infisical-backed values below would change their source and value.
        SDT_mail_host: process.env.SDT_mail_host,
        SDT_mail_noreplyFrom: process.env.SDT_mail_noreplyFrom,
        SDT_ai_provider_baseUrl: process.env.SDT_ai_provider_baseUrl,
        SDT_mapbox_serverToken: process.env.SDT_mapbox_serverToken
    }
    let storedHost = "smtp.startup.example"
    let storedSender = ""
    let storedBaseUrl = "https://openrouter.ai/api/v1"
    const vault = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        async fetch(request) {
            const path = new URL(request.url).pathname
            if (path === "/api/v1/auth/universal-auth/login") return Response.json({accessToken: "test-token"})
            if (path === "/api/v4/secrets/batch" && request.method === "PATCH") {
                const {secrets} = (await request.json()) as {secrets: {secretKey: string; secretValue: string}[]}
                storedHost = secrets.find(({secretKey}) => secretKey === key)!.secretValue
                storedSender = secrets.find(({secretKey}) => secretKey === senderKey)!.secretValue
                storedBaseUrl = secrets.find(({secretKey}) => secretKey === aiKey)!.secretValue
                return Response.json({})
            }
            if (path === "/api/v4/secrets" && request.method === "GET") {
                return Response.json({
                    secrets: [
                        {secretKey: key, secretValue: storedHost},
                        {secretKey: senderKey, secretValue: storedSender},
                        {secretKey: aiKey, secretValue: storedBaseUrl},
                        {secretKey: "mapbox_serverToken", secretValue: "mapbox-server-test"}
                    ]
                })
            }
            return new Response(null, {status: 404})
        }
    })

    try {
        for (const name of ["SDT_mail_host", "SDT_mail_noreplyFrom", "SDT_ai_provider_baseUrl", "SDT_mapbox_serverToken"]) {
            delete process.env[name]
        }
        process.env.SDT_database_sqlite_path = path.join(dir, "test.sqlite")
        process.env.SDT_security_sessionSecret = "test-session-secret"
        resetSettings()
        Object.assign(process.env, {
            SDT_INFISICAL_CLIENT_ID: "test-id",
            SDT_INFISICAL_CLIENT_SECRET: "test-secret",
            SDT_INFISICAL_PROJECT_ID: "test-project",
            SDT_INFISICAL_SITE_URL: vault.url.origin
        })
        await ensureAdminSchema()
        const startupSettings = getSettings()
        const view = await getSettingsView()
        expect(view.groups.flatMap(({fields}) => fields).find(({key}) => key === "mail.host")).toMatchObject({env: key, source: "infisical", value: "smtp.startup.example"})
        expect(view.groups.flatMap(({fields}) => fields).find(({key}) => key === "mail.noreplyFrom")).toMatchObject({env: senderKey, source: "infisical", secret: false, value: ""})
        expect(view.groups.flatMap(({fields}) => fields).find(({key}) => key === "mapbox.serverToken")).toMatchObject({
            env: "mapbox_serverToken",
            source: "infisical",
            secret: true,
            configured: true,
            value: null
        })
        const {revision} = view
        const app = createApp().use(
            eventHandler((event) => {
                event.context.admin = {email: "admin@example.test", name: "Test Admin"}
                return updateSettings(event)
            })
        )
        const response = await toWebHandler(app)(
            new Request("http://localhost/api/settings", {
                method: "PATCH",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({revision, changes: {"mail.host": "smtp.saved.example", "mail.noreplyFrom": "Saidatela <noreply@example.test>", "ai.provider.baseUrl": "https://provider.example.test/v1"}})
            })
        )
        expect(response.status).toBe(200)
        const result = (await response.json()) as SettingsUpdateResponse
        expect(storedHost).toBe("smtp.saved.example")
        expect(storedSender).toBe("Saidatela <noreply@example.test>")
        expect(storedBaseUrl).toBe("https://provider.example.test/v1")
        expect(result.groups.flatMap(({fields}) => fields).find(({key}) => key === "mail.host")?.value).toBe(storedHost)
        expect(result.groups.flatMap(({fields}) => fields).find(({key}) => key === "mail.noreplyFrom")?.value).toBe(storedSender)
        expect(result.groups.flatMap(({fields}) => fields).find(({key}) => key === "ai.provider.baseUrl")?.value).toBe(storedBaseUrl)
        expect(getSettings()).toBe(startupSettings)
        expect(result.restartRequired).toBe(true)
    } finally {
        vault.stop(true)
        await closeDatabase()
        rmSync(dir, {recursive: true, force: true})
        for (const [name, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[name]
            else process.env[name] = value
        }
        resetSettings()
    }
})
