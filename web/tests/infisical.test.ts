import {afterEach, beforeEach, describe, expect, spyOn, test} from "bun:test"
import {loadInfisicalSecrets} from "../server/utils/infisical"

const settings = {SDT_INFISICAL_CLIENT_ID: "client-id", SDT_INFISICAL_CLIENT_SECRET: "client-secret", SDT_INFISICAL_PROJECT_ID: "project-id"}

function secret(secretKey: string, secretValue: string) {
    return {secretKey, secretValue}
}

describe("Infisical secrets", () => {
    let fetchSpy: ReturnType<typeof spyOn>

    beforeEach(() => {
        fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}"))
    })

    afterEach(() => {
        fetchSpy.mockRestore()
    })

    test("does nothing without a client ID", async () => {
        expect(await loadInfisicalSecrets({SDT_INFISICAL_PROJECT_ID: "project-id"})).toEqual([])
        expect(fetchSpy).not.toHaveBeenCalled()
    })

    test("requires the client secret and project ID", async () => {
        await expect(loadInfisicalSecrets({SDT_INFISICAL_CLIENT_ID: "client-id", SDT_INFISICAL_PROJECT_ID: "project-id"})).rejects.toThrow("SDT_INFISICAL_CLIENT_SECRET")
        await expect(loadInfisicalSecrets({SDT_INFISICAL_CLIENT_ID: "client-id", SDT_INFISICAL_CLIENT_SECRET: "client-secret"})).rejects.toThrow("SDT_INFISICAL_PROJECT_ID")
        expect(fetchSpy).not.toHaveBeenCalled()
    })

    test("sets missing variables and keeps values that are already set", async () => {
        fetchSpy.mockResolvedValueOnce(Response.json({accessToken: "access-token"}))
        fetchSpy.mockResolvedValueOnce(
            Response.json({
                secrets: [
                    secret("SDT_security_sessionSecret", "direct"),
                    secret("SDT_database_d1_apiToken", "d1-token-infisical"),
                    secret("SDT_mail_password", "smtp-password"),
                    secret("CLOUDFLARE_API_TOKEN", "cloudflare-token"),
                    secret("APP_ENV", "unexpected"),
                    secret("SDT_INFISICAL_LOADED_KEYS", "unexpected"),
                    secret("SDT_SETTINGS_DIR", "unexpected")
                ],
                imports: [{secrets: [secret("SDT_security_sessionSecret", "imported"), secret("SDT_stripe_secretKey", "imported")]}]
            })
        )
        const env: Record<string, string | undefined> = {...settings, SDT_INFISICAL_ENVIRONMENT: "staging", SDT_database_d1_apiToken: "d1-token-local", SDT_mail_password: ""}

        expect((await loadInfisicalSecrets(env)).sort()).toEqual(["CLOUDFLARE_API_TOKEN", "SDT_mail_password", "SDT_security_sessionSecret", "SDT_stripe_secretKey"])

        expect(env.SDT_security_sessionSecret).toBe("direct")
        expect(env.SDT_stripe_secretKey).toBe("imported")
        expect(env.SDT_database_d1_apiToken).toBe("d1-token-local")
        expect(env.SDT_mail_password).toBe("smtp-password")
        expect(env.CLOUDFLARE_API_TOKEN).toBe("cloudflare-token")
        expect(env.APP_ENV).toBeUndefined()
        expect(env.SDT_INFISICAL_LOADED_KEYS).toBeUndefined()
        expect(env.SDT_SETTINGS_DIR).toBeUndefined()
        expect(env.SDT_INFISICAL_CLIENT_SECRET).toBeUndefined()

        const [loginUrl, loginInit] = fetchSpy.mock.calls[0]!
        expect(String(loginUrl)).toBe("https://app.infisical.com/api/v1/auth/universal-auth/login")
        expect(JSON.parse(String(loginInit?.body))).toEqual({clientId: "client-id", clientSecret: "client-secret"})
        const [secretsUrl, secretsInit] = fetchSpy.mock.calls[1]!
        const url = new URL(String(secretsUrl))
        expect(url.pathname).toBe("/api/v4/secrets")
        expect(Object.fromEntries(url.searchParams)).toEqual({projectId: "project-id", environment: "staging", secretPath: "/", expandSecretReferences: "true", includeImports: "true"})
        expect(new Headers(secretsInit?.headers).get("Authorization")).toBe("Bearer access-token")
    })

    test("fails when Infisical rejects the request", async () => {
        fetchSpy.mockResolvedValueOnce(new Response("Invalid credentials", {status: 401}))

        await expect(loadInfisicalSecrets({...settings})).rejects.toThrow("Infisical login failed: 401 Invalid credentials")
    })
})
