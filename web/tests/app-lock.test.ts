// The PWA app lock must re-lock on the server's 423 and refresh WebAuthn options before the server's challenge expires.
import {describe, expect, test} from "bun:test"
import {readdirSync, readFileSync} from "node:fs"
import {join} from "node:path"
import {appLockOptionsLifetimeMs, appLockOptionsStale, isAppLockedResponse, observeAppLockedResponses} from "../app/utils/app-lock"

const origin = "https://saidatela.test"

describe("appLockOptionsStale", () => {
    test("keeps options younger than the lifetime", () => {
        expect(appLockOptionsStale(1_000, 1_000)).toBe(false)
        expect(appLockOptionsStale(1_000, 1_000 + appLockOptionsLifetimeMs - 1)).toBe(false)
    })

    test("refreshes options once the lifetime has passed", () => {
        expect(appLockOptionsStale(1_000, 1_000 + appLockOptionsLifetimeMs)).toBe(true)
        expect(appLockOptionsStale(0, 10 * 60_000)).toBe(true)
    })

    test("refreshes before the server's 5-minute challenge lifetime", () => {
        const source = readFileSync(join(import.meta.dir, "../server/api/auth/app-lock.post.ts"), "utf8")
        const lifetime = source.match(/challengeLifetimeMs = (\d+) \* (\d+) \* (\d+)/)
        expect(lifetime).not.toBeNull()
        const serverLifetime = lifetime!.slice(1).reduce((product, value) => product * Number(value), 1)
        expect(appLockOptionsLifetimeMs).toBeLessThan(serverLifetime)
    })
})

describe("isAppLockedResponse", () => {
    test("locks on a 423 from the app's own API", () => {
        expect(isAppLockedResponse(423, `${origin}/api/children`, origin)).toBe(true)
        expect(isAppLockedResponse(423, `${origin}/api/auth/app-lock`, origin)).toBe(true)
    })

    test("ignores other statuses, other origins and non-API paths", () => {
        expect(isAppLockedResponse(401, `${origin}/api/children`, origin)).toBe(false)
        expect(isAppLockedResponse(500, `${origin}/api/children`, origin)).toBe(false)
        expect(isAppLockedResponse(423, "https://other.test/api/children", origin)).toBe(false)
        expect(isAppLockedResponse(423, `${origin}.evil.test/api/children`, origin)).toBe(false)
        expect(isAppLockedResponse(423, `${origin}/apix`, origin)).toBe(false)
        expect(isAppLockedResponse(423, "", origin)).toBe(false)
    })

    test("the server only answers 423 for the app lock", () => {
        const files = (dir: string): string[] => readdirSync(dir, {withFileTypes: true}).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : entry.name.endsWith(".ts") ? [join(dir, entry.name)] : []))
        const uses = files(join(import.meta.dir, "../server")).flatMap((file) => readFileSync(file, "utf8").match(/\b423\b.*/g) ?? [])
        expect(uses.length).toBeGreaterThan(0)
        for (const use of uses) {
            expect(use).toContain("server.errors.appLocked")
        }
    })
})

describe("observeAppLockedResponses", () => {
    test("also observes a client that was created before the fetch transport was wrapped", async () => {
        const response = new Response("locked", {status: 423})
        Object.defineProperty(response, "url", {value: `${origin}/api/family`})
        const request = new Request(response.url, {method: "PATCH", body: JSON.stringify({name: "New name"})})
        const transport = {
            fetch: (async (input, init) => {
                expect(input).toBe(request)
                expect(init?.credentials).toBe("same-origin")
                return response
            }) satisfies typeof globalThis.fetch
        }
        const existingClient = () => transport.fetch(request, {credentials: "same-origin"})
        let locked = false
        transport.fetch = observeAppLockedResponses(transport.fetch, origin, () => {
            locked = true
        })

        const result = await existingClient()
        expect(locked).toBe(true)
        expect(result).toBe(response)
        expect(await result.text()).toBe("locked")
    })
})
