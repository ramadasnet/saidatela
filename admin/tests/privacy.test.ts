// Redaction of consented family data in the admin user detail, and the subscription guard of account deletion (privacy critical).
import {afterAll, beforeAll, describe, expect, test} from "bun:test"
import {mkdtempSync, rmSync} from "node:fs"
import {createServer, type Server} from "node:http"
import {tmpdir} from "node:os"
import path from "node:path"
import {createEvent, type H3Event} from "h3"
import {createId} from "../../web/server/data/ids"
import {hasPushSubscription, savePushSubscription} from "../../web/server/data/push-subscriptions"
import {getFamily, getUser, insertChild, insertDevice, insertFamily, insertSession, insertUser, setUserFamily, updateFamily, updateUserPreferences} from "../../web/server/data/records"
import {closeDatabase, execute, one} from "../../web/server/data/sql"
import {iso} from "../../web/server/data/rows"
import {resetSettings} from "../../web/server/utils/settings"
import type {ChildConfig} from "../../web/shared/types/domain"
import {deleteUserAccount, getUserDetail, revokeUserSessions} from "../server/utils/users"
import {ensureAdminSchema} from "../server/utils/store"
import {statistics} from "../server/utils/stats"

const dir = mkdtempSync(path.join(tmpdir(), "saidatela-admin-privacy-"))
const previousAppEnv = process.env.APP_ENV
;(globalThis as Record<string, unknown>).createError ??= (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const config: ChildConfig = {
    privacyMode: false,
    dailyLimitMinutes: {mon: 60, tue: 60, wed: 60, thu: 60, fri: 60, sat: 60, sun: 60},
    windows: {mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null},
    holiday: null,
    apps: [],
    system: {settingsBlocked: false, storeBlocked: false},
    nextDns: null,
    schedules: [],
    locationSchedules: [],
    bonuses: null
}

const now = new Date()
const familyId = createId()
const ownerId = createId()
const memberId = createId()
const otherFamilyId = createId()
const otherOwnerId = createId()
const deviceId = createId()

// Minimal HTTP harness: real H3 events with a signed-in admin identity, dispatching to the two functions under test.
let server: Server
let baseUrl: string

async function handle(event: H3Event): Promise<void> {
    const url = event.node.req.url ?? ""
    try {
        let result: unknown
        if (url.startsWith("/user/")) {
            result = await getUserDetail(event, url.slice("/user/".length))
        } else if (url.startsWith("/revoke/")) {
            result = await revokeUserSessions(event, url.slice("/revoke/".length))
        } else if (url.startsWith("/delete/")) {
            result = await deleteUserAccount(event, url.slice("/delete/".length))
        } else {
            throw Object.assign(new Error("Not found"), {statusCode: 404})
        }
        event.node.res.statusCode = 200
        event.node.res.end(JSON.stringify(result))
    } catch (error) {
        event.node.res.statusCode = (error as {statusCode?: number}).statusCode ?? 500
        event.node.res.end(JSON.stringify({error: error instanceof Error ? error.message : String(error)}))
    }
}

async function detail(id: string): Promise<unknown> {
    const response = await fetch(`${baseUrl}/user/${id}`)
    if (!response.ok) {
        throw new Error(`detail failed: ${response.status}`)
    }
    return response.json()
}

beforeAll(async () => {
    delete process.env.APP_ENV
    process.env.SDT_database_sqlite_path = path.join(dir, "test.sqlite")
    process.env.SDT_database_d1_accountId = ""
    process.env.SDT_database_d1_databaseId = ""
    process.env.SDT_database_d1_apiToken = ""
    resetSettings()
    await closeDatabase()
    await ensureAdminSchema()

    await insertFamily({_id: familyId, name: "Testfamily Alpha", ownerUserId: ownerId, timezone: "UTC", plan: "max", stripeSubscriptionStatus: "active", createdAt: now, updatedAt: now})
    await insertUser({_id: ownerId, email: "owner@example.com", familyId, providers: [], createdAt: now, updatedAt: now})
    await insertUser({_id: memberId, email: "member@example.com", familyId, providers: [], createdAt: now, updatedAt: now})
    const childId = createId()
    await insertChild({_id: childId, familyId, name: "Secret Kid One", color: "#ff0000", config, createdAt: now, updatedAt: now})
    await insertDevice({
        _id: deviceId,
        familyId,
        childId,
        name: "Secret Kid One Phone",
        platform: "ios",
        status: "active",
        protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
        apps: [],
        allowAllAppsUntil: null,
        lastLocation: {address: "Secret Street 1, Berlin", latitude: 52.5, longitude: 13.4, at: now},
        createdAt: now,
        updatedAt: now
    })
    // Single-owner family with a renewing status but no subscription id, for the deletion guard.
    await insertFamily({_id: otherFamilyId, name: "Other", ownerUserId: otherOwnerId, timezone: "UTC", plan: "plus", stripeSubscriptionStatus: "active", createdAt: now, updatedAt: now})
    await insertUser({_id: otherOwnerId, email: "other@example.com", familyId: otherFamilyId, providers: [], createdAt: now, updatedAt: now})

    server = createServer((req, res) => {
        const event = createEvent(req, res)
        event.context.admin = {email: "admin@example.com", name: "Admin"}
        void handle(event)
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    baseUrl = `http://127.0.0.1:${(server.address() as {port: number}).port}`
})

afterAll(async () => {
    server?.close()
    await closeDatabase()
    if (previousAppEnv === undefined) {
        delete process.env.APP_ENV
    } else {
        process.env.APP_ENV = previousAppEnv
    }
    resetSettings()
    rmSync(dir, {recursive: true, force: true})
})

describe("getUserDetail redaction", () => {
    test("without consent no child, device, address or family names leave the server", async () => {
        const body = JSON.stringify(await detail(ownerId))
        expect(body).not.toContain("Secret Kid One")
        expect(body).not.toContain("Secret Kid One Phone")
        expect(body).not.toContain("Secret Street")
        expect(body).not.toContain("Testfamily Alpha")
        expect(body).toContain("Child 1")
    })

    test("with an active consent they appear", async () => {
        await updateUserPreferences(ownerId, {supportAccessGrantedAt: iso(now), supportAccessExpiresAt: iso(new Date(now.getTime() + 60_000))}, now)
        const body = JSON.stringify(await detail(ownerId))
        expect(body).toContain("Secret Kid One")
        expect(body).toContain("Secret Kid One Phone")
        expect(body).toContain("Secret Street")
        expect(body).toContain("Testfamily Alpha")
    })

    test("a grant past its stored expiry no longer counts", async () => {
        const expired = new Date(now.getTime() - 60_000)
        await updateUserPreferences(ownerId, {supportAccessGrantedAt: iso(expired), supportAccessExpiresAt: iso(now)}, now)
        const body = JSON.stringify(await detail(ownerId))
        expect(body).not.toContain("Secret Kid One")
        expect(body).not.toContain("Secret Street")
        expect(body).not.toContain("Testfamily Alpha")
    })
})

test("the pairing chart counts completed pairings on the pairing day, not registration day", async () => {
    const measuredAt = new Date(now.getTime() + 86_400_000)
    const before = await statistics(measuredAt)
    expect(before.signups.reduce((total, row) => total + row.devices, 0)).toBe(0)
    await execute(`UPDATE devices SET paired_at = ? WHERE id = ?`, [iso(measuredAt), deviceId])
    const after = await statistics(measuredAt)
    expect(after.signups.filter((row) => row.devices > 0).map(({date, devices}) => ({date, devices}))).toEqual([{date: iso(measuredAt).slice(0, 10), devices: 1}])
})

const pushKeys = {p256dh: "test-key", auth: "test-auth"}
const pushEndpoint = (userId: string) => `https://fcm.googleapis.com/fcm/send/${userId}`

test("revoking a parent's sessions also stops their guardian push", async () => {
    const tokenHash = createId()
    const ownerTokenHash = createId()
    await insertSession({_id: createId(), userId: memberId, tokenHash, createdAt: now, expiresAt: new Date(now.getTime() + 60_000)})
    await insertSession({_id: createId(), userId: ownerId, tokenHash: ownerTokenHash, createdAt: now, expiresAt: new Date(now.getTime() + 60_000)})
    expect(await savePushSubscription(memberId, tokenHash, pushEndpoint(memberId), pushKeys)).toBe("saved")
    expect(await savePushSubscription(ownerId, ownerTokenHash, pushEndpoint(ownerId), pushKeys)).toBe("saved")
    expect((await fetch(`${baseUrl}/revoke/${memberId}`, {method: "POST"})).status).toBe(200)
    expect(await one(`SELECT 1 FROM sessions WHERE user_id = ?`, [memberId])).toBeNull()
    expect(await savePushSubscription(memberId, tokenHash, pushEndpoint(memberId), pushKeys)).toBe("unauthorized")
    expect(await hasPushSubscription(memberId, pushEndpoint(memberId))).toBe(false)
    expect(await hasPushSubscription(ownerId, pushEndpoint(ownerId))).toBe(true)
})

test("an admin_delete_user trigger with any other definition is replaced", async () => {
    await execute(`DROP TRIGGER admin_delete_user`)
    await execute(`CREATE TRIGGER admin_delete_user INSTEAD OF DELETE ON admin_deletable_users BEGIN DELETE FROM push_subscriptions WHERE user_id = OLD.id; DELETE FROM users WHERE id = OLD.id; END`)
    await ensureAdminSchema()
    const trigger = await one<{sql: string}>(`SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'admin_delete_user'`)
    expect(trigger?.sql).toContain("DELETE FROM push_subscriptions WHERE user_id = OLD.id")
    expect(trigger?.sql).toContain("DELETE FROM sessions WHERE user_id = OLD.id")
})

describe("deleteUserAccount", () => {
    test("refuses the owner of a family whose subscription still renews, even without a subscription id", async () => {
        const response = await fetch(`${baseUrl}/delete/${otherOwnerId}`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({confirmEmail: "other@example.com"})})
        expect(response.status).toBe(409)
        const body = (await response.json()) as {error: string}
        expect(body.error).toContain("subscription")
    })

    test("refuses an owner with another parent and does not delete the family", async () => {
        const response = await fetch(`${baseUrl}/delete/${ownerId}`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({confirmEmail: "owner@example.com"})})
        expect(response.status).toBe(409)
        expect(((await response.json()) as {error: string}).error).toContain("other parents")
        expect(await getFamily(familyId)).not.toBeNull()
    })

    test("rolls back a failed owner deletion and can retry without orphaning a parent", async () => {
        await updateFamily(otherFamilyId, {stripeSubscriptionStatus: "canceled", updatedAt: now})
        const tokenHash = createId()
        await insertSession({_id: createId(), userId: otherOwnerId, tokenHash, createdAt: now, expiresAt: new Date(now.getTime() + 60_000)})
        expect(await savePushSubscription(otherOwnerId, tokenHash, pushEndpoint(otherOwnerId), pushKeys)).toBe("saved")
        await execute(`CREATE TRIGGER test_abort_user_delete BEFORE DELETE ON users WHEN OLD.email = 'other@example.com' BEGIN SELECT RAISE(ABORT, 'test delete failed'); END`)
        const remove = () => fetch(`${baseUrl}/delete/${otherOwnerId}`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({confirmEmail: "other@example.com"})})
        try {
            expect((await remove()).status).toBe(500)
            expect(await getFamily(otherFamilyId)).not.toBeNull()
            expect(await getUser(otherOwnerId)).not.toBeNull()
        } finally {
            await execute(`DROP TRIGGER test_abort_user_delete`)
        }
        expect((await remove()).status).toBe(200)
        expect(await getFamily(otherFamilyId)).toBeNull()
        expect(await getUser(otherOwnerId)).toBeNull()
        expect(await hasPushSubscription(otherOwnerId, pushEndpoint(otherOwnerId))).toBe(false)
        expect(await setUserFamily(memberId, otherFamilyId, now)).toBe(false)
        expect((await getUser(memberId))?.familyId).toBe(familyId)
    })
})
