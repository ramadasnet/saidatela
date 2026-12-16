// A locked app lock session, or a browser recovering from one by email, must not get back in through a provider
// session that is still signed in on the device: provider sign in is hidden, refused when started and refused when
// it returns, unless email sign in is not configured.
import {afterAll, beforeAll, beforeEach, describe, expect, test} from "bun:test"
import {mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import path from "node:path"
import type {H3Event} from "h3"

interface TestEvent {
    method: string
    cookies: Map<string, {value: string; options?: Record<string, unknown>}>
    query: Record<string, string>
    params: Record<string, string>
    headers: Record<string, string>
    redirect?: {location: string; status: number}
}
const globals = globalThis as Record<string, unknown>
globals.createError ??= (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)
globals.defineEventHandler = (handler: unknown) => handler
globals.getCookie = (event: TestEvent, name: string) => event.cookies.get(name)?.value
globals.setCookie = (event: TestEvent, name: string, value: string, options?: Record<string, unknown>) => event.cookies.set(name, {value, options})
globals.deleteCookie = (event: TestEvent, name: string) => event.cookies.delete(name)
globals.getQuery = (event: TestEvent) => event.query
globals.getRouterParam = (event: TestEvent, name: string) => event.params[name]
globals.setHeader = (event: TestEvent, name: string, value: string) => {
    event.headers[name] = value
}
globals.assertMethod = (event: TestEvent, method: string) => {
    if (event.method !== method) {
        throw new Error(`Expected ${method}`)
    }
}
globals.readBody = async () => ({})
globals.sendRedirect = (event: TestEvent, location: string, status = 302) => {
    event.redirect = {location, status}
    return location
}

const {createId} = await import("../server/data/ids")
const {insertAppLockCredential, lockAppLock} = await import("../server/data/app-lock")
const {insertFamily, insertOAuthTransaction, insertSession, insertUser} = await import("../server/data/records")
const {closeDatabase, one} = await import("../server/data/sql")
const {appLockCookie, appLockRecoveryCookie, oauthBlockedByAppLock, startAppLockRecovery} = await import("../server/domain/auth/session")
const {generateOpaqueToken, hashSecret} = await import("../server/utils/codes")
const {getSettings, resetSettings} = await import("../server/utils/settings")
const startHandler = (await import("../server/api/auth/[provider].get")).default as unknown as (event: H3Event) => Promise<unknown>
const callbackHandler = (await import("../server/api/auth/[provider]/callback")).default as unknown as (event: H3Event) => Promise<unknown>
const providersHandler = (await import("../server/api/auth/providers.get")).default as unknown as (event: H3Event) => Promise<Record<string, boolean>>

const dir = mkdtempSync(path.join(tmpdir(), "saidatela-app-lock-oauth-"))
const saved = Object.fromEntries(["APP_ENV", "SDT_mail_password", "SDT_mail_user", "SDT_auth_google_clientId", "SDT_auth_google_clientSecret"].map((key) => [key, process.env[key]]))

function browser(query: Record<string, string> = {}) {
    return {method: "GET", cookies: new Map(), query, params: {provider: "google"}, headers: {}} as TestEvent & H3Event
}

// A signed in browser; `lock` enrolls an app lock that is either unlocked in this browser or locked.
async function signedIn(lock?: "unlocked" | "locked") {
    const now = new Date()
    const familyId = createId()
    const userId = createId()
    const sessionId = createId()
    const token = generateOpaqueToken(32)
    await insertFamily({_id: familyId, name: "Family", ownerUserId: userId, timezone: "UTC", plan: "free", createdAt: now, updatedAt: now})
    await insertUser({_id: userId, email: `${userId}@example.com`, familyId, providers: [], createdAt: now, updatedAt: now})
    await insertSession({_id: sessionId, userId, tokenHash: hashSecret(token), createdAt: now, expiresAt: new Date(now.getTime() + 60 * 60_000)})
    const event = browser()
    event.cookies.set(getSettings().auth.session.cookie, {value: token})
    if (lock) {
        const unlockToken = generateOpaqueToken(32)
        await insertAppLockCredential(sessionId, createId(), "public-key", 0, hashSecret(unlockToken), new Date(now.getTime() + 5 * 60_000).toISOString())
        event.cookies.set(appLockCookie, {value: unlockToken})
        if (lock === "locked") {
            await lockAppLock(sessionId)
        }
    }
    return {event, token}
}

// Store a pending provider login, as if it had been started before the app lock engaged.
async function pendingLogin() {
    const state = generateOpaqueToken(32)
    const now = new Date()
    await insertOAuthTransaction({_id: createId(), provider: "google", stateHash: hashSecret(state), codeVerifier: "verifier", redirect: "/dashboard", createdAt: now, expiresAt: new Date(now.getTime() + 10 * 60_000)})
    return state
}

const pendingCount = async (state: string) => (await one<{count: number}>(`SELECT COUNT(*) AS count FROM oauth_transactions WHERE state_hash = ?`, [hashSecret(state)]))?.count

function setEmailLogin(enabled: boolean) {
    if (enabled) {
        delete process.env.SDT_mail_user
        process.env.SDT_mail_password = "smtp-token"
    } else {
        delete process.env.SDT_mail_password
        process.env.SDT_mail_user = "smtp-user"
    }
    resetSettings()
}

beforeAll(async () => {
    delete process.env.APP_ENV
    process.env.SDT_database_sqlite_path = path.join(dir, "test.sqlite")
    process.env.SDT_database_d1_accountId = ""
    process.env.SDT_database_d1_databaseId = ""
    process.env.SDT_database_d1_apiToken = ""
    process.env.SDT_security_sessionSecret ??= "app-lock-oauth-test-secret"
    process.env.SDT_auth_google_clientId = "google-client"
    process.env.SDT_auth_google_clientSecret = "google-secret"
    setEmailLogin(true)
    await closeDatabase()
})

beforeEach(() => setEmailLogin(true))

afterAll(async () => {
    await closeDatabase()
    for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) {
            delete process.env[key]
        } else {
            process.env[key] = value
        }
    }
    resetSettings()
    rmSync(dir, {recursive: true, force: true})
})

describe("oauthBlockedByAppLock", () => {
    test("blocks a locked session and a browser recovering by email", async () => {
        expect(await oauthBlockedByAppLock((await signedIn("locked")).event)).toBe("locked")
        const recovering = browser()
        startAppLockRecovery(recovering)
        expect(await oauthBlockedByAppLock(recovering)).toBe("recovery")
    })

    test("does not block an unlocked session, a session without app lock or a signed out browser", async () => {
        expect(await oauthBlockedByAppLock((await signedIn("unlocked")).event)).toBeNull()
        expect(await oauthBlockedByAppLock((await signedIn()).event)).toBeNull()
        expect(await oauthBlockedByAppLock(browser())).toBeNull()
    })

    test("a session whose unlock cookie is missing is still locked", async () => {
        const {event} = await signedIn("unlocked")
        event.cookies.delete(appLockCookie)
        expect(await oauthBlockedByAppLock(event)).toBe("locked")
    })

    test("blocks nothing when email sign in is not configured", async () => {
        const locked = (await signedIn("locked")).event
        const recovering = browser()
        startAppLockRecovery(recovering)
        setEmailLogin(false)
        expect(await oauthBlockedByAppLock(locked)).toBeNull()
        expect(await oauthBlockedByAppLock(recovering)).toBeNull()
    })
})

describe("GET /api/auth/providers", () => {
    test("hides the providers from a locked session", async () => {
        expect(await providersHandler((await signedIn("locked")).event)).toMatchObject({googleLogin: false, microsoftLogin: false, appleLogin: false, magicLinkLogin: true, appLockRecovery: false})
    })

    test("hides the providers while recovering by email", async () => {
        const event = browser()
        startAppLockRecovery(event)
        expect(await providersHandler(event)).toMatchObject({googleLogin: false, magicLinkLogin: true, appLockRecovery: true})
    })

    test("lists the providers for an unlocked session, a session without app lock, and without email sign in", async () => {
        expect(await providersHandler((await signedIn("unlocked")).event)).toMatchObject({googleLogin: true, appLockRecovery: false})
        expect(await providersHandler((await signedIn()).event)).toMatchObject({googleLogin: true, appLockRecovery: false})
        const locked = (await signedIn("locked")).event
        setEmailLogin(false)
        expect(await providersHandler(locked)).toMatchObject({googleLogin: true, magicLinkLogin: false, appLockRecovery: false})
    })
})

describe("GET /api/auth/[provider]", () => {
    test("sends a locked session to the lock screen", async () => {
        const {event} = await signedIn("locked")
        event.query = {redirect: "/dashboard/children"}
        await startHandler(event)
        expect(event.redirect?.location).toBe("/dashboard/unlock?redirect=%2Fdashboard%2Fchildren")
    })

    test("sends a recovering browser to the email-only login", async () => {
        const event = browser({redirect: "//evil.test"})
        startAppLockRecovery(event)
        await startHandler(event)
        const location = new URL(event.redirect!.location, "https://saidatela.test")
        expect(location.pathname).toBe("/login")
        expect(location.searchParams.get("recovery")).toBe("1")
        expect(location.searchParams.get("redirect")).toBe("/dashboard")
    })

    test("starts the provider login for an unlocked session, a session without app lock, and without email sign in", async () => {
        const events = [(await signedIn("unlocked")).event, (await signedIn()).event]
        const locked = (await signedIn("locked")).event
        for (const event of events) {
            await startHandler(event)
            expect(event.redirect?.location).toStartWith("https://accounts.google.com/")
        }
        setEmailLogin(false)
        await startHandler(locked)
        expect(locked.redirect?.location).toStartWith("https://accounts.google.com/")
    })
})

describe("GET /api/auth/[provider]/callback", () => {
    test("refuses to finish a login started before the session locked", async () => {
        const {event, token} = await signedIn("locked")
        const state = await pendingLogin()
        event.query = {code: "code", state}
        await callbackHandler(event)
        expect(event.redirect?.location).toBe("/dashboard/unlock?redirect=%2Fdashboard")
        expect(event.cookies.get(getSettings().auth.session.cookie)?.value).toBe(token)
        expect(await pendingCount(state)).toBe(1)
    })

    test("refuses to finish a login while recovering by email and keeps the recovery cookie", async () => {
        const event = browser()
        startAppLockRecovery(event)
        const state = await pendingLogin()
        event.query = {code: "code", state}
        await callbackHandler(event)
        expect(event.redirect?.location).toStartWith("/login?recovery=1&")
        expect(event.cookies.has(appLockRecoveryCookie)).toBe(true)
        expect(event.cookies.has(getSettings().auth.session.cookie)).toBe(false)
        expect(await pendingCount(state)).toBe(1)
    })

    test("goes on to finish the login for an unlocked session, a session without app lock, and without email sign in", async () => {
        // The transaction is consumed, which shows the callback got past the app lock check.
        const events = [(await signedIn("unlocked")).event, (await signedIn()).event]
        const locked = (await signedIn("locked")).event
        const finish = async (event: TestEvent & H3Event) => {
            const state = await pendingLogin()
            event.query = {code: "code", state}
            const realFetch = globalThis.fetch
            globalThis.fetch = (async () => new Response("unavailable", {status: 503})) as unknown as typeof fetch
            try {
                await callbackHandler(event)
            } finally {
                globalThis.fetch = realFetch
            }
            expect(event.redirect?.location).toStartWith("/login?error=")
            expect(await pendingCount(state)).toBe(0)
        }
        for (const event of events) {
            await finish(event)
        }
        setEmailLogin(false)
        await finish(locked)
    })
})
