// Names of the Infisical connection variables: a wrong lookup skips the vault and stops production from starting.
import {afterEach, beforeEach, describe, expect, test} from "bun:test"
import path from "node:path"
import {infisicalConfigured, infisicalEnabled, infisicalOptions} from "../server/utils/settings-files"

const standard = {
    SDT_infisical_clientId: "id",
    SDT_infisical_clientSecret: "secret",
    SDT_infisical_projectId: "project",
    SDT_infisical_environment: "staging",
    SDT_infisical_secretPath: "/app",
    SDT_infisical_siteUrl: "https://eu.infisical.com"
}
const uppercase = {
    SDT_INFISICAL_CLIENT_ID: "old-id",
    SDT_INFISICAL_CLIENT_SECRET: "old-secret",
    SDT_INFISICAL_PROJECT_ID: "old-project",
    SDT_INFISICAL_ENVIRONMENT: "old-staging",
    SDT_INFISICAL_SECRET_PATH: "/old",
    SDT_INFISICAL_SITE_URL: "https://old.example.com"
}
const standardOptions = {clientId: "id", clientSecret: "secret", projectId: "project", environment: "staging", secretPath: "/app", siteUrl: "https://eu.infisical.com"}
const uppercaseOptions = {clientId: "old-id", clientSecret: "old-secret", projectId: "old-project", environment: "old-staging", secretPath: "/old", siteUrl: "https://old.example.com"}

describe("Infisical connection variables", () => {
    const {env} = process
    const keys = [...Object.keys(standard), ...Object.keys(uppercase)]
    const original = keys.map((key) => [key, env[key]] as const)

    beforeEach(() => {
        for (const key of keys) delete env[key]
    })

    afterEach(() => {
        for (const [key, value] of original) {
            if (value === undefined) delete env[key]
            else env[key] = value
        }
    })

    test("reads the standard names", () => {
        Object.assign(env, standard)
        expect(infisicalOptions()).toEqual(standardOptions)
        expect(infisicalConfigured()).toBe(true)
    })

    test("still reads the uppercase names", () => {
        Object.assign(env, uppercase)
        expect(infisicalOptions()).toEqual(uppercaseOptions)
        expect(infisicalConfigured()).toBe(true)
    })

    test("prefers the standard names, unless they are empty", () => {
        Object.assign(env, uppercase, standard)
        expect(infisicalOptions()).toEqual(standardOptions)
        for (const key of Object.keys(standard)) env[key] = ""
        expect(infisicalOptions()).toEqual(uppercaseOptions)
    })

    test("is disabled without a client ID", () => {
        expect(infisicalEnabled()).toBe(false)
        expect(infisicalOptions()).toMatchObject({environment: "prod", secretPath: "/", siteUrl: "https://app.infisical.com"})
    })

    test("a partial configuration stops startup, ignoring SMU_INFISICAL_* variables", async () => {
        const child = Bun.spawn([process.execPath, "-e", 'await import("./server/utils/settings.ts")'], {
            cwd: path.join(import.meta.dir, ".."),
            env: {...env, NODE_ENV: "production", SDT_infisical_clientId: "id", SMU_INFISICAL_CLIENT_SECRET: "other", SMU_INFISICAL_PROJECT_ID: "other"},
            stdout: "ignore",
            stderr: "pipe"
        })
        const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()])
        expect(code).not.toBe(0)
        expect(stderr).toContain("SDT_infisical_clientSecret and SDT_infisical_projectId are required when SDT_infisical_clientId is set")
    })
})
