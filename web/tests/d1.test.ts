// D1 SQL behavior that the screen-time and time-request flows depend on.
import {afterAll, beforeAll, describe, expect, spyOn, test} from "bun:test"
import {existsSync, mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import path from "node:path"
import * as webPush from "web-push"
import {consumeAppLockChallenge, deleteAppLock, getAppLockCredential, insertAppLockCredential, lockAppLock, renewAppLock, saveAppLockChallenge, unlockAppLock} from "../server/data/app-lock"
import {createId} from "../server/data/ids"
import {hasPushSubscription, maxPushSubscriptionsPerUser, savePushSubscription, removeSessionPushSubscription} from "../server/data/push-subscriptions"
import {
    claimPromoExpiry,
    clearSchedulesIfUnentitled,
    compareAndSetChildConfig,
    countBonusUses,
    completePromoExpiry,
    deleteSessionByTokenHash,
    deleteSessionsForUser,
    deleteUsageByChild,
    findUserByProvider,
    getChild,
    getDevice,
    getFamily,
    getSessionAccount,
    getUsageDay,
    getUser,
    grantRequestMinutes,
    insertBonusUseWithinLimits,
    insertChild,
    insertDevice,
    insertFamily,
    insertNotification,
    insertSession,
    insertUsageDay,
    insertTimeRequest,
    insertUser,
    listAppUsage,
    listFamiliesPendingPromoExpiry,
    listNotifications,
    listPendingCommands,
    listTopAppUsage,
    markNotificationsRead,
    promoExpiryClaimLeaseMs,
    releasePromoExpiryClaim,
    setUserFamily,
    updateChild,
    updateDevice,
    updateFamily,
    updateUserProfile,
    updateUserPreferences,
    upsertAppUsage
} from "../server/data/records"
import {closeDatabase, ensureSchema, execute, isDuplicateColumnError, isUniqueViolation, one, pingDatabase, purgeExpired, query} from "../server/data/sql"
import {serializeAccount, setPreferences, setSupportAccess} from "../server/domain/account/preferences"
import {hasAppUnlock, serializeUser} from "../server/domain/auth/session"
import {useBonus} from "../server/domain/children/bonuses"
import {createChildEntry, revokeExtraTime, updateChildEntry} from "../server/domain/children/manage"
import {serializeChildren} from "../server/domain/children/serialize"
import {enqueueForChild, enqueueTimeRequestExtraTime} from "../server/domain/devices/commands"
import {settleForceBlock} from "../server/domain/devices/force-block"
import {listFamilyDevices, setDeviceForceBlock} from "../server/domain/devices/manage"
import {serializeDevice} from "../server/domain/devices/serialize"
import {buildDeviceState} from "../server/domain/devices/state"
import {countUnprotectedDevices, planLimits} from "../server/domain/family/entitlement"
import {updateFamilyDetails} from "../server/domain/family/manage"
import {addNotification, listFamilyNotifications, markFamilyNotificationsRead, settleGuardianPushes} from "../server/domain/notifications/notify"
import {matchesPushRecovery, pushEndpointSchema, pushRecoveryProof, pushRecoverySchema, sendGuardianPush} from "../server/domain/notifications/push"
import {createTimeRequest} from "../server/domain/time-requests/requests"
import {removeMember} from "../server/domain/family/account"
import {hashSecret} from "../server/utils/codes"
import logger from "../server/utils/logger"
import {getSettings, resetSettings} from "../server/utils/settings"
import type {ChildConfig, NotificationType} from "../shared/types/domain"
import {localDate, minutesToClock} from "../shared/time"
import {recordEvents, recordEventOnce, childTimeline, deviceEventDedupeKey} from "../server/domain/events/record"

const dir = mkdtempSync(path.join(tmpdir(), "saidatela-d1-"))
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

beforeAll(async () => {
    delete process.env.APP_ENV
    process.env.SDT_database_sqlite_path = path.join(dir, "test.sqlite")
    process.env.SDT_database_d1_accountId = ""
    process.env.SDT_database_d1_databaseId = ""
    process.env.SDT_database_d1_apiToken = ""
    process.env.SDT_security_sessionSecret ??= "d1-test-secret"
    resetSettings()
    await closeDatabase()
})

afterAll(async () => {
    await closeDatabase()
    if (previousAppEnv === undefined) {
        delete process.env.APP_ENV
    } else {
        process.env.APP_ENV = previousAppEnv
    }
    resetSettings()
    rmSync(dir, {recursive: true, force: true})
})

describe("D1 constraints", () => {
    test("app lock challenges are one-use, expiring, and bound to the session and purpose", async () => {
        const now = new Date()
        const id = createId()
        const expiresAt = new Date(now.getTime() + 60_000)
        await insertSession({_id: id, userId: createId(), tokenHash: createId(), createdAt: now, expiresAt})
        await saveAppLockChallenge(id, "register", "enroll", expiresAt)
        expect(await consumeAppLockChallenge(createId(), "register", now)).toBeUndefined()
        expect(await consumeAppLockChallenge(id, "unlock", now)).toBeUndefined()
        expect(await consumeAppLockChallenge(id, "register", now)).toBe("enroll")
        expect(await consumeAppLockChallenge(id, "register", now)).toBeUndefined()
        await saveAppLockChallenge(id, "unlock", "assert", expiresAt)
        expect(await consumeAppLockChallenge(id, "unlock", expiresAt)).toBeUndefined()
    })

    test("app lock leases are session-bound, cannot be renewed after expiry, and are revoked on lock or logout", async () => {
        const now = new Date()
        const instant = now.toISOString()
        const later = new Date(now.getTime() + 30_000).toISOString()
        const expiresAt = new Date(now.getTime() + 60_000)
        const id = createId()
        const tokenHash = createId()
        const otherTokenHash = createId()
        const userId = createId()
        await insertSession({_id: id, userId, tokenHash, createdAt: now, expiresAt})
        await insertSession({_id: createId(), userId, tokenHash: otherTokenHash, createdAt: now, expiresAt})
        await insertAppLockCredential(id, "credential", "public-key", 4, "first", later)
        const lock = (await getSessionAccount(tokenHash, now))!.appLock!
        expect(hasAppUnlock(lock, null, instant)).toBe(false)
        expect(hasAppUnlock(lock, "wrong", instant)).toBe(false)
        expect(hasAppUnlock(lock, "first", instant)).toBe(true)
        expect(hasAppUnlock(lock, "first", later)).toBe(false)
        expect((await getSessionAccount(otherTokenHash, now))?.appLock).toBeNull()
        expect(await renewAppLock(id, "first", later, expiresAt.toISOString())).toBe(0)
        await lockAppLock(id)
        expect(hasAppUnlock((await getSessionAccount(tokenHash, now))!.appLock!, "first", instant)).toBe(false)
        expect(await deleteAppLock(id, "first", instant)).toBe(0)
        expect(await unlockAppLock(id, "credential", 4, 5, "second", later)).toBe(1)
        expect(await unlockAppLock(id, "credential", 4, 5, "retry", later)).toBe(0)
        expect(await deleteAppLock(id, "second", instant)).toBe(1)
        expect((await getSessionAccount(tokenHash, now))?.appLock).toBeNull()
        await insertAppLockCredential(id, "credential", "public-key", 5, "third", later)
        await deleteSessionByTokenHash(tokenHash)
        expect(await getAppLockCredential(id)).toBeNull()
    })

    test("guardian push is opt-in by browser, follows current family and locale, and prunes only expired endpoints", async () => {
        const now = new Date()
        const familyId = createId()
        const userId = createId()
        const otherUserId = createId()
        const endpoints = ["live", "expired", "retry", "other", "logged-out"].map((id) => `https://fcm.googleapis.com/fcm/send/${id}`)
        const keys = {p256dh: "test-key", auth: "test-auth"}
        await insertFamily({_id: familyId, name: "Family", ownerUserId: userId, timezone: "UTC", plan: "free", createdAt: now, updatedAt: now})
        await insertUser({_id: userId, email: `${userId}@example.com`, familyId, preferences: {locale: "de"}, providers: [], createdAt: now, updatedAt: now})
        await insertUser({_id: otherUserId, email: `${otherUserId}@example.com`, familyId: createId(), providers: [], createdAt: now, updatedAt: now})
        const tokenHash = createId()
        const otherTokenHash = createId()
        await insertSession({_id: createId(), userId, tokenHash, createdAt: now, expiresAt: new Date(now.getTime() + 60_000)})
        await insertSession({_id: createId(), userId: otherUserId, tokenHash: otherTokenHash, createdAt: now, expiresAt: new Date(now.getTime() + 60_000)})
        for (const [i, endpoint] of endpoints.entries()) {
            await savePushSubscription(i === 3 ? otherUserId : userId, i === 3 ? otherTokenHash : tokenHash, endpoint, keys)
        }
        await removeSessionPushSubscription(tokenHash, endpoints[3]!)
        await removeSessionPushSubscription(tokenHash, endpoints[4]!)
        expect(await hasPushSubscription(otherUserId, endpoints[3]!)).toBe(true)
        expect(await hasPushSubscription(userId, endpoints[4]!)).toBe(false)

        const previousPublicKey = process.env.SDT_webPush_publicKey
        const previousPrivateKey = process.env.SDT_webPush_privateKey
        const vapid = webPush.generateVAPIDKeys()
        process.env.SDT_webPush_publicKey = vapid.publicKey
        process.env.SDT_webPush_privateKey = vapid.privateKey
        resetSettings()
        const send = spyOn(webPush, "sendNotification").mockImplementation(async ({endpoint}) => {
            if (endpoint === endpoints[1] || endpoint === endpoints[2]) {
                throw Object.assign(new Error("Push delivery failed"), {statusCode: endpoint === endpoints[1] ? 410 : 503})
            }
            return {statusCode: 201, body: "", headers: {}}
        })
        try {
            const input = {type: "time_requested", title: "server.notifications.timeRequested.title", message: "server.notifications.timeRequested.message", params: {child: "Private name", minutes: 5}, childId: "child-test"} as const
            const id = createId()
            await addNotification(familyId, input, id)
            await addNotification(familyId, input, id)
            await settleGuardianPushes()
            expect(send.mock.calls.map(([subscription]) => subscription.endpoint).sort()).toEqual(endpoints.slice(0, 3).sort())
            const payload = JSON.parse(String(send.mock.calls[0]?.[1]))
            expect(payload).toMatchObject({title: "Saidatela", url: "/dashboard/children/child-test?tab=time", id})
            expect(payload.body).toContain("Bildschirmzeit")
            expect(JSON.stringify(payload)).not.toContain("Private name")
            expect(await hasPushSubscription(userId, endpoints[1]!)).toBe(false)
            expect(await hasPushSubscription(userId, endpoints[2]!)).toBe(true)

            expect(await setUserFamily(otherUserId, familyId, now)).toBe(true)
            await updateUserPreferences(otherUserId, {notificationLevel: "important"}, now)
            send.mockClear()
            await sendGuardianPush(familyId, createId(), "time_requested")
            expect(send.mock.calls.map(([subscription]) => subscription.endpoint).sort()).toEqual([endpoints[0]!, endpoints[2]!].sort())

            send.mockClear()
            await sendGuardianPush(familyId, createId(), "protection_tampered")
            expect(send.mock.calls.map(([subscription]) => subscription.endpoint).sort()).toEqual([endpoints[0]!, endpoints[2]!, endpoints[3]!].sort())

            await updateUserPreferences(userId, {notificationLevel: "important"}, now)
            send.mockClear()
            await sendGuardianPush(familyId, createId(), "bonus_used")
            expect(send).not.toHaveBeenCalled()
        } finally {
            send.mockRestore()
            for (const [key, value] of Object.entries({SDT_webPush_publicKey: previousPublicKey, SDT_webPush_privateKey: previousPrivateKey})) {
                if (value === undefined) {
                    delete process.env[key]
                } else {
                    process.env[key] = value
                }
            }
            resetSettings()
        }
    })

    test("Web Push auto-generates and persists a VAPID key pair in D1 when settings are empty", async () => {
        const {guardianPushConfig} = await import("../server/domain/notifications/push")
        const {resetVapidKeysCache} = await import("../server/data/push-subscriptions")
        const previousPublicKey = process.env.SDT_webPush_publicKey
        const previousPrivateKey = process.env.SDT_webPush_privateKey
        delete process.env.SDT_webPush_publicKey
        delete process.env.SDT_webPush_privateKey
        resetSettings()
        resetVapidKeysCache()
        try {
            const first = await guardianPushConfig()
            expect(first.publicKey).toBeTruthy()
            expect(first.privateKey).toBeTruthy()
            resetVapidKeysCache()
            const second = await guardianPushConfig()
            expect(second.publicKey).toBe(first.publicKey)
            expect(second.privateKey).toBe(first.privateKey)
        } finally {
            for (const [key, value] of Object.entries({SDT_webPush_publicKey: previousPublicKey, SDT_webPush_privateKey: previousPrivateKey})) {
                if (value === undefined) {
                    delete process.env[key]
                } else {
                    process.env[key] = value
                }
            }
            resetSettings()
            resetVapidKeysCache()
        }
    })

    test("a push recovery proof can only be used by the account that received it", () => {
        const owner = createId()
        const proof = pushRecoveryProof(owner)
        expect(pushRecoverySchema.safeParse(proof).success).toBe(true)
        expect(matchesPushRecovery(owner, proof)).toBe(true)
        expect(matchesPushRecovery(createId(), proof)).toBe(false)
    })

    test("Web Push accepts subscription URLs from Chrome, Firefox, Safari and Edge", () => {
        expect(pushEndpointSchema.safeParse("https://fcm.googleapis.com/fcm/send/test").success).toBe(true)
        expect(pushEndpointSchema.safeParse("https://fcm.googleapis.com/wp/test-token").success).toBe(true)
        expect(pushEndpointSchema.safeParse("https://jmt17.google.com/fcm/send/device:token").success).toBe(true)
        expect(pushEndpointSchema.safeParse("https://jmt17.google.com/wp/device:token").success).toBe(true)
        expect(pushEndpointSchema.safeParse("https://jmt42.google.com/fcm/send/device%3Atoken").success).toBe(true)
        expect(pushEndpointSchema.safeParse("https://updates.push.services.mozilla.com/wpush/v2/test").success).toBe(true)
        expect(pushEndpointSchema.safeParse("https://web.push.apple.com/test").success).toBe(true)
        expect(pushEndpointSchema.safeParse("https://wns2-par02p.notify.windows.com/w/?token=test").success).toBe(true)
    })

    test("Web Push rejects non-HTTPS, private and lookalike hosts and non-FCM Google URLs", () => {
        expect(pushEndpointSchema.safeParse("http://jmt17.google.com/fcm/send/test").success).toBe(false)
        expect(pushEndpointSchema.safeParse("https://localhost/fcm/send/test").success).toBe(false)
        expect(pushEndpointSchema.safeParse("https://10.0.0.1/fcm/send/test").success).toBe(false)
        expect(pushEndpointSchema.safeParse("https://[::1]/fcm/send/test").success).toBe(false)
        expect(pushEndpointSchema.safeParse("https://jmt17.google.com.attacker.example/fcm/send/test").success).toBe(false)
        expect(pushEndpointSchema.safeParse("https://notgoogle.com/fcm/send/test").success).toBe(false)
        expect(pushEndpointSchema.safeParse("https://fcm.googleapis.com.attacker.example/fcm/send/test").success).toBe(false)
        expect(pushEndpointSchema.safeParse("https://fcm.googleapis.com@127.0.0.1/fcm/send/test").success).toBe(false)
        expect(pushEndpointSchema.safeParse("https://jmt17.google.com:8080/fcm/send/test").success).toBe(false)
        expect(pushEndpointSchema.safeParse("https://jmt17.google.com/search").success).toBe(false)
        expect(pushEndpointSchema.safeParse("https://jmt17.google.com/fcm/send/%2e%2e%2fsearch").success).toBe(false)
        expect(pushEndpointSchema.safeParse("https://jmt17.google.com/wp/%2e%2e%2fsearch").success).toBe(false)
    })

    test("schema initialization records a fingerprint only after applying schema", async () => {
        const index = () => one("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'events_child'")
        await execute("DELETE FROM app_schema")
        await execute("DROP INDEX events_child")
        await execute("INSERT INTO app_schema (fingerprint) VALUES (?)", ["older-schema"])
        await closeDatabase()

        await ensureSchema()
        expect(await index()).toEqual({name: "events_child"})
        const applied = await one<{fingerprint: string}>("SELECT fingerprint FROM app_schema WHERE fingerprint <> ?", ["older-schema"])
        expect(applied?.fingerprint).toMatch(/^[a-f0-9]{64}$/)

        await closeDatabase()
        await ensureSchema()
        expect(await index()).toEqual({name: "events_child"})
    })

    test("removing a parent signs them out and stops their guardian push", async () => {
        const now = new Date()
        const familyId = createId()
        const ownerId = createId()
        const memberId = createId()
        await insertFamily({_id: familyId, name: "Push family", ownerUserId: ownerId, timezone: "UTC", plan: "max", createdAt: now, updatedAt: now})
        await insertUser({_id: ownerId, email: `${ownerId}@example.com`, familyId, providers: [], createdAt: now, updatedAt: now})
        await insertUser({_id: memberId, email: `${memberId}@example.com`, familyId, providers: [], createdAt: now, updatedAt: now})
        const keys = {p256dh: "test-key", auth: "test-auth"}
        const ownerEndpoint = `https://fcm.googleapis.com/fcm/send/${ownerId}`
        const memberEndpoint = `https://fcm.googleapis.com/fcm/send/${memberId}`
        const tokenHash = createId()
        const ownerTokenHash = createId()
        await insertSession({_id: createId(), userId: memberId, tokenHash, createdAt: now, expiresAt: new Date(now.getTime() + 60_000)})
        await insertSession({_id: createId(), userId: ownerId, tokenHash: ownerTokenHash, createdAt: now, expiresAt: new Date(now.getTime() + 60_000)})
        await savePushSubscription(ownerId, ownerTokenHash, ownerEndpoint, keys)
        await savePushSubscription(memberId, tokenHash, memberEndpoint, keys)

        await removeMember((await getFamily(familyId))!, memberId)
        expect(await getSessionAccount(tokenHash, now)).toBeNull()
        expect(await hasPushSubscription(memberId, memberEndpoint)).toBe(false)
        expect(await hasPushSubscription(ownerId, ownerEndpoint)).toBe(true)
    })

    test("guardian push writes require the same unexpired session even after initial authentication", async () => {
        const now = new Date()
        const userId = createId()
        const familyId = createId()
        const tokenHash = createId()
        const expiredTokenHash = createId()
        const endpoint = `https://fcm.googleapis.com/fcm/send/${userId}`
        const keys = {p256dh: "test-key", auth: "test-auth"}
        await insertFamily({_id: familyId, ownerUserId: userId, name: "Push family", timezone: "UTC", plan: "free", createdAt: now, updatedAt: now})
        await insertUser({_id: userId, familyId, email: `${userId}@example.com`, providers: [], createdAt: now, updatedAt: now})
        await insertSession({_id: createId(), userId, tokenHash, createdAt: now, expiresAt: new Date(now.getTime() + 60_000)})
        await insertSession({_id: createId(), userId, tokenHash: expiredTokenHash, createdAt: now, expiresAt: now})
        expect(await savePushSubscription(userId, expiredTokenHash, endpoint, keys)).toBe("unauthorized")
        expect(await savePushSubscription(userId, tokenHash, endpoint, keys)).toBe("saved")
        expect(await savePushSubscription(userId, tokenHash, endpoint, keys)).toBe("saved")

        const account = await getSessionAccount(tokenHash, now)
        expect(account?.user?._id).toBe(userId)
        await deleteSessionsForUser(userId)
        expect(await hasPushSubscription(userId, endpoint)).toBe(false)
        expect(await savePushSubscription(account!.user!._id, tokenHash, endpoint, keys)).toBe("unauthorized")
        expect(await hasPushSubscription(userId, endpoint)).toBe(false)
    })

    test("guardian push never takes over another user's endpoint and keeps a bounded number per user", async () => {
        const now = new Date()
        const [userId, otherUserId] = [createId(), createId()]
        const [tokenHash, otherTokenHash] = [createId(), createId()]
        for (const [id, hash] of [
            [userId, tokenHash],
            [otherUserId, otherTokenHash]
        ] as const) {
            await insertUser({_id: id, familyId: createId(), email: `${id}@example.com`, providers: [], createdAt: now, updatedAt: now})
            await insertSession({_id: createId(), userId: id, tokenHash: hash, createdAt: now, expiresAt: new Date(now.getTime() + 60_000)})
        }
        const keys = {p256dh: "test-key", auth: "test-auth"}
        const shared = `https://fcm.googleapis.com/fcm/send/shared-${userId}`
        expect(await savePushSubscription(userId, tokenHash, shared, keys)).toBe("saved")
        expect(await savePushSubscription(otherUserId, otherTokenHash, shared, {p256dh: "other-key", auth: "other-auth"})).toBe("conflict")
        expect(await hasPushSubscription(userId, shared)).toBe(true)
        expect(await hasPushSubscription(otherUserId, shared)).toBe(false)
        expect(await one(`SELECT p256dh, auth FROM push_subscriptions WHERE endpoint = ?`, [shared])).toEqual(keys)

        const endpoints = Array.from({length: maxPushSubscriptionsPerUser + 1}, (_, i) => `https://fcm.googleapis.com/fcm/send/${userId}-${i}`)
        for (const endpoint of endpoints) {
            expect(await savePushSubscription(userId, tokenHash, endpoint, keys)).toBe("saved")
        }
        const stored = await query<{endpoint: string}>(`SELECT endpoint FROM push_subscriptions WHERE user_id = ?`, [userId])
        expect(stored.rows.map(({endpoint}) => endpoint).sort()).toEqual(endpoints.slice(-maxPushSubscriptionsPerUser).sort())
        // Re-saving the oldest kept endpoint never prunes that endpoint itself.
        expect(await savePushSubscription(userId, tokenHash, endpoints[1]!, keys)).toBe("saved")
        expect(await hasPushSubscription(userId, endpoints[1]!)).toBe(true)
    })

    test("support access is shown and revoked at family level, and does not follow a parent", async () => {
        const now = new Date()
        const owner = {_id: createId(), email: "consent-owner@example.com", familyId: createId(), providers: [], createdAt: now, updatedAt: now}
        const member = {...owner, _id: createId(), email: "consent-member@example.com"}
        const family = {_id: owner.familyId, name: "Consent", ownerUserId: owner._id, timezone: "UTC", plan: "free" as const, createdAt: now, updatedAt: now}
        const other = {...family, _id: createId(), ownerUserId: member._id}
        await insertFamily(family)
        await insertFamily(other)
        await insertUser(owner)
        await insertUser(member)
        const days = getSettings().admin.supportAccess.days
        await expect(setSupportAccess(owner, family._id, days + 1, now)).rejects.toMatchObject({statusCode: 409})
        await setSupportAccess(owner, family._id, days, now)
        expect((await serializeAccount(member, family, [])).supportAccess?.grantedAt).toBe(now.toISOString())
        await setSupportAccess(member, family._id, days, now)
        await setSupportAccess(member, family._id, null, now)
        expect((await serializeAccount(owner, family, [])).supportAccess).toBeNull()
        expect((await getUser(member._id))?.preferences?.supportAccessExpiresAt).toBeUndefined()

        await setSupportAccess(member, family._id, days, now)
        await setUserFamily(member._id, other._id, now)
        await expect(setSupportAccess(member, family._id, days, now)).rejects.toMatchObject({statusCode: 409})
        await expect(setSupportAccess({...member, familyId: other._id}, family._id, days, now)).rejects.toMatchObject({statusCode: 409})
        expect((await serializeAccount(member, other, [])).supportAccess).toBeNull()
        await setUserFamily(member._id, family._id, now)
        expect((await serializeAccount(owner, family, [])).supportAccess).toBeNull()
    })

    test("joined session lookup observes expiry, revocation and the current family", async () => {
        const now = new Date()
        const userId = createId()
        const first = {_id: createId(), name: "First", ownerUserId: userId, timezone: "UTC", plan: "free" as const, createdAt: now, updatedAt: now}
        const second = {...first, _id: createId(), ownerUserId: createId()}
        await insertFamily(first)
        await insertFamily(second)
        await insertUser({_id: userId, email: `${userId}@example.com`, familyId: first._id, providers: [], createdAt: now, updatedAt: now})
        const tokenHash = createId()
        const expiresAt = new Date(now.getTime() + 60_000)
        await insertSession({_id: createId(), userId, tokenHash, createdAt: now, expiresAt})
        const original = (await getSessionAccount(tokenHash, now))!
        expect(original.family?._id).toBe(first._id)
        expect(original.user?._id).toBe(userId)
        expect(serializeUser({user: original.user!, family: original.family!}).isOwner).toBe(true)
        await setUserFamily(userId, second._id, now)
        const moved = (await getSessionAccount(tokenHash, now))!
        expect(serializeUser({user: moved.user!, family: moved.family!})).toMatchObject({familyId: second._id, isOwner: false})
        expect(await getSessionAccount(tokenHash, expiresAt)).toBeNull()
        await deleteSessionByTokenHash(tokenHash)
        expect(await getSessionAccount(tokenHash, now)).toBeNull()
    })

    test("batch child serialization preserves usage and device entitlement per child", async () => {
        const now = new Date()
        const date = localDate(now, "UTC")
        const family = {_id: createId(), ownerUserId: createId(), name: "Family", timezone: "UTC", plan: "free" as const, createdAt: now, updatedAt: now}
        await insertFamily(family)
        const children = [createId(), createId()].sort()
        for (const [index, childId] of children.entries()) {
            await insertChild({_id: childId, familyId: family._id, name: `Child ${index}`, color: "#2f5bea", config, createdAt: now, updatedAt: now})
            const deviceId = createId()
            await insertDevice({
                _id: deviceId,
                familyId: family._id,
                childId,
                name: `Device ${index}`,
                platform: "android",
                status: "active",
                protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
                apps: [],
                forceBlocked: true,
                createdAt: now,
                updatedAt: now
            })
            await insertUsageDay({_id: createId(), familyId: family._id, childId, date, devices: {[deviceId]: (index + 1) * 100}, extraMinutes: index, updatedAt: now})
        }
        const actual = await serializeChildren(family)
        expect(actual.map((child) => [child.id, child.devices[0]?.name, child.devices[0]?.forceBlocked, child.today.usedSeconds, child.today.extraMinutes])).toEqual([
            [children[0], "Device 0", true, 100, 0],
            [children[1], "Device 1", false, 200, 1]
        ])
    })
    test("paused devices are not reported as blocked by the allowed window", async () => {
        const now = new Date()
        const family = {_id: createId(), ownerUserId: createId(), name: "Paused", timezone: "UTC", plan: "free" as const, createdAt: now, updatedAt: now}
        const childId = createId()
        const deviceId = createId()
        const minute = now.getUTCHours() * 60 + now.getUTCMinutes()
        const window = {start: minutesToClock(minute + 5), end: minutesToClock(minute + 10)}
        const childConfig = {...config, windows: {mon: window, tue: window, wed: window, thu: window, fri: window, sat: window, sun: window}}
        await insertFamily(family)
        await insertChild({_id: childId, familyId: family._id, name: "Paused child", color: "#2f5bea", config: childConfig, createdAt: now, updatedAt: now})
        await insertDevice({
            _id: deviceId,
            familyId: family._id,
            childId,
            name: "Paused device",
            platform: "android",
            status: "active",
            protection: {active: false, disabledAt: now, disabledBy: "code", reactivateAt: null},
            apps: [],
            forceBlocked: false,
            createdAt: now,
            updatedAt: now
        })

        const [child] = await serializeChildren(family)
        expect(child?.devices[0]?.protection.active).toBe(false)
        expect(child?.today.blockedUntil).toBeNull()
    })

    test("saves measurement units per guardian and preserves other preferences", async () => {
        const now = new Date()
        const userId = createId()
        const otherUserId = createId()
        const family = {_id: createId(), name: "Family", ownerUserId: userId, timezone: "UTC", plan: "free" as const, createdAt: now, updatedAt: now}
        await insertFamily(family)
        const user = {_id: userId, email: `${userId}@example.com`, familyId: family._id, providers: [], preferences: {locale: "de" as const}, createdAt: now, updatedAt: now}
        await insertUser(user)
        await insertUser({...user, _id: otherUserId, email: `${otherUserId}@example.com`, preferences: undefined})
        expect((await serializeAccount(user, family, [])).measurementSystem).toBe("metric")
        expect(serializeUser({user, family}).measurementSystem).toBe("metric")

        const updated = await setPreferences(user, {measurementSystem: "imperial"})
        expect((await serializeAccount(updated, family, [])).measurementSystem).toBe("imperial")
        expect((await getUser(userId))?.preferences).toEqual({locale: "de", measurementSystem: "imperial"})

        await updateUserPreferences(userId, {locale: "pt-BR"}, now)
        expect((await getUser(userId))?.preferences).toEqual({locale: "pt-BR", measurementSystem: "imperial"})
        expect(serializeUser({user: (await getUser(userId))!, family}).measurementSystem).toBe("imperial")
        expect(serializeUser({user: (await getUser(otherUserId))!, family}).measurementSystem).toBe("metric")
    })

    test("defaults to all and saves the notification level per guardian", async () => {
        const now = new Date()
        const userId = createId()
        const otherUserId = createId()
        const family = {_id: createId(), name: "Family", ownerUserId: userId, timezone: "UTC", plan: "free" as const, createdAt: now, updatedAt: now}
        await insertFamily(family)
        const user = {_id: userId, email: `${userId}@example.com`, familyId: family._id, providers: [], preferences: {locale: "de" as const}, createdAt: now, updatedAt: now}
        const otherUser = {...user, _id: otherUserId, email: `${otherUserId}@example.com`, preferences: undefined}
        await insertUser(user)
        await insertUser(otherUser)

        expect((await serializeAccount(user, family, [])).notificationLevel).toBe("all")
        const updated = await setPreferences(user, {notificationLevel: "important"})
        expect((await serializeAccount(updated, family, [])).notificationLevel).toBe("important")
        expect((await getUser(userId))?.preferences).toEqual({locale: "de", notificationLevel: "important"})
        expect((await serializeAccount((await getUser(otherUserId))!, family, [])).notificationLevel).toBe("all")
    })

    test("only Max can write location schedules, and only entitled mobile devices receive them", async () => {
        const now = new Date()
        const family = {_id: createId(), name: "Family", ownerUserId: createId(), timezone: "UTC", plan: "max" as const, stripeSubscriptionStatus: "active", createdAt: now, updatedAt: now}
        const child = {_id: createId(), familyId: family._id, name: "Ada", color: "#2f5bea", config, createdAt: now, updatedAt: now}
        const user = {_id: family.ownerUserId, email: "guardian@example.com", familyId: family._id, providers: [], createdAt: now, updatedAt: now}
        const device = {
            _id: createId(),
            familyId: family._id,
            childId: child._id,
            name: "Tablet",
            platform: "android" as const,
            status: "active" as const,
            protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
            apps: [],
            allowAllAppsUntil: null,
            createdAt: now,
            updatedAt: now
        }
        await insertFamily(family)
        await insertChild(child)
        await insertDevice(device)
        const promises: Promise<unknown>[] = []
        const event = {waitUntil: (promise: Promise<unknown>) => promises.push(promise)} as unknown as Parameters<typeof updateChildEntry>[0]
        const patch = {locationSchedules: [{name: "Guitar", days: ["mon" as const], start: "15:00", end: "16:00", latitude: 52.5, longitude: 13.4, radiusMeters: 150}]}
        const plusFamily = {...family, plan: "plus" as const}
        await expect(updateChildEntry(event, {family: plusFamily, user}, child, {config: patch})).rejects.toMatchObject({statusCode: 403})
        expect((await getChild(child._id))?.config.locationSchedules).toEqual([])
        await updateChildEntry(event, {family, user}, child, {config: patch})
        await Promise.all(promises)
        const stored = (await getChild(child._id))!
        expect(stored.config.locationSchedules).toEqual([{...patch.locationSchedules[0]!, id: expect.stringMatching(/^geo_/)}])
        expect((await buildDeviceState(device, stored, family)).config.locationSchedules).toEqual(stored.config.locationSchedules)
        expect((await buildDeviceState({...device, platform: "ios"}, stored, family)).config.locationSchedules).toEqual(stored.config.locationSchedules)
        expect((await buildDeviceState({...device, platform: "macos"}, stored, family)).config.locationSchedules).toEqual([])
        expect((await buildDeviceState(device, stored, plusFamily)).config.locationSchedules).toEqual([])
    })
    test("revoking extra time clears only today's allowance and syncs active devices once", async () => {
        const now = new Date()
        const family = {_id: createId(), name: "Family", ownerUserId: createId(), timezone: "Pacific/Kiritimati", plan: "max" as const, stripeSubscriptionStatus: "active", createdAt: now, updatedAt: now}
        const user = {_id: family.ownerUserId, email: "guardian@example.com", displayName: "Guardian", familyId: family._id, providers: [], createdAt: now, updatedAt: now}
        const child = {_id: createId(), familyId: family._id, name: "Ada", color: "#2f5bea", config: {...config, privacyMode: true}, createdAt: now, updatedAt: now}
        const device = {
            _id: createId(),
            familyId: family._id,
            childId: child._id,
            name: "Tablet",
            platform: "android" as const,
            status: "active" as const,
            protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
            apps: [],
            allowAllAppsUntil: null,
            createdAt: now,
            updatedAt: now
        }
        const second = {...device, _id: createId(), name: "Phone"}
        const pending = {...device, _id: createId(), status: "pending" as const}
        await insertFamily(family)
        await insertChild(child)
        await insertDevice(device)
        await insertDevice(second)
        await insertDevice(pending)

        const today = localDate(now, family.timezone)
        const yesterday = localDate(new Date(now.getTime() - 86_400_000), family.timezone)
        const work: Promise<unknown>[] = []
        const event = {waitUntil: (promise: Promise<unknown>) => work.push(promise)} as unknown as Parameters<typeof revokeExtraTime>[0]
        const revoke = () => revokeExtraTime(event, {family, user}, child)
        const timeline = () => childTimeline(family._id, child._id, {}, 10)

        expect((await revoke()).today.extraMinutes).toBe(0)
        expect(await getUsageDay(child._id, today)).toBeNull()
        expect(work).toHaveLength(0)
        expect(await timeline()).toEqual([])

        const day = {_id: createId(), familyId: family._id, childId: child._id, date: today, devices: {[device._id]: 420}, extraMinutes: 15, updatedAt: now}
        await insertUsageDay(day)
        await insertUsageDay({...day, _id: createId(), date: yesterday})
        const requestId = createId()
        expect(await grantRequestMinutes(family._id, child._id, today, 15, requestId, now)).toBe(true)
        await enqueueForChild(child._id, "extra_time", {minutes: 15})
        await enqueueTimeRequestExtraTime(child._id, 15, requestId)
        expect((await listPendingCommands(device._id, 10)).map((command) => command.type)).toEqual(["extra_time", "extra_time"])

        await execute("CREATE TEMP TRIGGER reject_extra_time_reset BEFORE UPDATE OF extra_minutes ON usage_days BEGIN SELECT RAISE(ABORT, 'extra time reset failed'); END")
        try {
            await expect(revoke()).rejects.toThrow("extra time reset failed")
            expect((await getUsageDay(child._id, today))?.extraMinutes).toBe(30)
            expect(await listPendingCommands(device._id, 10)).toHaveLength(2)
            expect(work).toHaveLength(0)
            expect(await timeline()).toEqual([])
        } finally {
            await execute("DROP TRIGGER reject_extra_time_reset")
        }

        expect((await revoke()).today).toMatchObject({extraMinutes: 0, usedSeconds: 420, remainingSeconds: 3180})
        expect(work).toHaveLength(1)
        await Promise.all(work)
        expect((await buildDeviceState(device, child, family)).allowance.extraSeconds).toBe(0)
        expect((await listPendingCommands(device._id, 10)).map((command) => command.type)).toEqual(["sync"])
        expect((await listPendingCommands(second._id, 10)).map((command) => command.type)).toEqual(["sync"])
        expect(await listPendingCommands(pending._id, 10)).toEqual([])
        expect(await timeline()).toEqual([expect.objectContaining({type: "extra_time_revoked", data: {by: "Guardian"}})])
        expect((await getUsageDay(child._id, yesterday))?.extraMinutes).toBe(15)
        expect(await grantRequestMinutes(family._id, child._id, today, 15, requestId, now)).toBe(false)
        await enqueueTimeRequestExtraTime(child._id, 15, requestId)
        expect((await listPendingCommands(device._id, 10)).map((command) => command.type)).toEqual(["sync"])

        expect((await revoke()).today.extraMinutes).toBe(0)
        expect(work).toHaveLength(1)
        expect(await timeline()).toHaveLength(1)
    })

    test("privacy filters batch and deduplicated timeline writes centrally", async () => {
        const now = new Date()
        const childId = createId()
        const familyId = createId()
        await insertChild({_id: childId, familyId, name: "Private", color: "#2f5bea", config: {...config, privacyMode: true}, createdAt: now, updatedAt: now})
        expect(await recordEvents(familyId, childId, [])).toBe(0)
        expect(await recordEvents(familyId, childId, [{type: "location_updated"}, {type: "extra_time"}])).toBe(1)
        expect(await recordEventOnce(familyId, childId, {type: "wifi_connected"}, createId())).toBe(false)
        const key = createId()
        expect(await recordEventOnce(familyId, childId, {type: "device_paired"}, key)).toBe(true)
        expect(await recordEventOnce(familyId, childId, {type: "device_paired"}, key)).toBe(false)
        expect((await childTimeline(familyId, childId, {}, 10)).map((entry) => entry.type).sort()).toEqual(["device_paired", "extra_time"])
        expect(await childTimeline(createId(), childId, {}, 10)).toEqual([])
        await updateChild(childId, {config, updatedAt: now})
        expect(await recordEvents(familyId, childId, [{type: "location_updated"}])).toBe(1)
    })
    test("a retried app_used batch does not duplicate timeline entries", async () => {
        const now = new Date()
        const childId = createId()
        const familyId = createId()
        const deviceId = createId()
        const otherDeviceId = createId()
        await insertChild({_id: childId, familyId, name: "Retry", color: "#2f5bea", config, createdAt: now, updatedAt: now})
        const at = new Date("2026-03-02T10:00:00.000Z")
        const reported = [
            {type: "app_used" as const, at, data: {appId: "com.example.game"}},
            {type: "app_used" as const, at, data: {appId: "com.example.chat"}},
            {type: "wifi_connected" as const, at, data: {ssid: "Home"}}
        ]
        const keyed = (device: string, entries: typeof reported) => entries.map((entry) => ({...entry, deviceId: device, dedupeKey: deviceEventDedupeKey(device, entry)}))
        const appUsed = async () => (await childTimeline(familyId, childId, {}, 20)).filter((entry) => entry.type === "app_used")
        expect(deviceEventDedupeKey(deviceId, reported[2]!)).toBeUndefined()
        await recordEvents(familyId, childId, keyed(deviceId, reported))
        // The device resends the exact same batch after losing the response.
        await recordEvents(familyId, childId, keyed(deviceId, reported))
        expect((await appUsed()).map((entry) => entry.data.appId).sort()).toEqual(["com.example.chat", "com.example.game"])
        expect((await childTimeline(familyId, childId, {}, 20)).filter((entry) => entry.type === "wifi_connected")).toHaveLength(2)
        // Another device, or a later use of the same app, is still a new entry.
        await recordEvents(familyId, childId, keyed(otherDeviceId, [reported[0]!]))
        await recordEvents(familyId, childId, keyed(deviceId, [{...reported[0]!, at: new Date(at.getTime() + 1000)}]))
        expect(await appUsed()).toHaveLength(4)
    })
    test("timeline pagination includes events tied at the timestamp boundary", async () => {
        const now = new Date()
        const childId = createId()
        const familyId = createId()
        const at = new Date("2026-03-01T10:00:00.000Z")
        await insertChild({_id: childId, familyId, name: "Timeline", color: "#2f5bea", config, createdAt: now, updatedAt: now})
        await recordEvents(
            familyId,
            childId,
            ["one", "two", "three"].map((name) => ({type: "app_installed" as const, data: {name}, at}))
        )

        const first = await childTimeline(familyId, childId, {}, 2)
        const second = await childTimeline(familyId, childId, {before: at, beforeId: first.at(-1)!.id}, 2)
        const overlap = await childTimeline(familyId, childId, {after: new Date(at.getTime() - 1)}, 10)

        expect(first).toHaveLength(2)
        expect(second).toHaveLength(1)
        expect(new Set([...first, ...second].map((event) => event.id)).size).toBe(3)
        expect(overlap).toHaveLength(3)
    })
    test("grants a time request once and keeps a single pending request per child and day", async () => {
        const now = new Date()
        const familyId = createId()
        const userId = createId()
        const childId = createId()
        const deviceId = createId()
        await insertFamily({_id: familyId, name: "Family", ownerUserId: userId, timezone: "UTC", plan: "free", createdAt: now, updatedAt: now})
        await insertUser({_id: userId, email: `${userId}@example.com`, familyId, providers: [], createdAt: now, updatedAt: now})
        await insertChild({_id: childId, familyId, name: "Ada", color: "#2f5bea", config, createdAt: now, updatedAt: now})
        await insertDevice({
            _id: deviceId,
            familyId,
            childId,
            name: "Tablet",
            platform: "android",
            status: "pending",
            protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
            apps: [],
            allowAllAppsUntil: null,
            createdAt: now,
            updatedAt: now
        })
        expect((await getDevice(deviceId))?.name).toBe("Tablet")
        await updateUserProfile(userId, "Pat", null, JSON.stringify({provider: "google", externalId: "ext-1"}), now)
        expect((await findUserByProvider("google", "ext-1"))?._id).toBe(userId)
        const requestId = createId()
        await insertTimeRequest({
            _id: requestId,
            familyId,
            childId,
            deviceId,
            date: "2026-10-04",
            minutes: 15,
            status: "pending",
            pendingDate: "2026-10-04",
            tokenHash: `hash-${requestId}`,
            createdAt: now,
            expiresAt: new Date(now.getTime() + 60_000)
        })
        let duplicate = false
        try {
            await insertTimeRequest({
                _id: createId(),
                familyId,
                childId,
                deviceId,
                date: "2026-10-04",
                minutes: 15,
                status: "pending",
                pendingDate: "2026-10-04",
                tokenHash: `hash-${createId()}`,
                createdAt: now,
                expiresAt: new Date(now.getTime() + 60_000)
            })
        } catch (error) {
            duplicate = isUniqueViolation(error)
            if (!duplicate) {
                throw error
            }
        }
        expect(duplicate).toBe(true)
        expect(await grantRequestMinutes(familyId, childId, "2026-10-04", 15, requestId, now)).toBe(true)
        expect(await grantRequestMinutes(familyId, childId, "2026-10-04", 15, requestId, now)).toBe(false)
        expect(await execute(`UPDATE children SET color = ? WHERE id = ?`, ["#112233", childId])).toBe(1)
        expect(await compareAndSetChildConfig(childId, now, config, new Date())).toBe(true)
        await upsertAppUsage(
            familyId,
            childId,
            deviceId,
            "2026-10-04",
            [
                {appId: "a", usedSeconds: 10},
                {appId: "b", usedSeconds: 4}
            ],
            now
        )
        await upsertAppUsage(
            familyId,
            childId,
            deviceId,
            "2026-10-04",
            [
                {appId: "a", usedSeconds: 3},
                {appId: "b", usedSeconds: 9}
            ],
            now
        )
        const usage = await listAppUsage(childId, ["a", "b"], "2026-10-04", "2026-10-04")
        expect(usage.map((row) => row.usedSeconds).sort((left, right) => left - right)).toEqual([9, 10])
        expect(await listTopAppUsage(childId, "2026-10-04", "2026-10-04")).toEqual([
            {appId: "a", usedSeconds: 10},
            {appId: "b", usedSeconds: 9}
        ])
        const many = Array.from({length: 20}, (_, index) => ({appId: `app-${index}`, usedSeconds: index + 1}))
        await upsertAppUsage(familyId, childId, deviceId, "2026-10-04", many, now)
        expect(
            await listAppUsage(
                childId,
                many.map((app) => app.appId),
                "2026-10-04",
                "2026-10-04"
            )
        ).toHaveLength(20)
        await deleteUsageByChild(childId)
        expect(await listAppUsage(childId, ["a", "b"], "2026-10-04", "2026-10-04")).toEqual([])
    })

    test("production does not create a local database file", async () => {
        const file = path.join(dir, "prod.sqlite")
        process.env.APP_ENV = "production"
        process.env.SDT_database_sqlite_path = file
        process.env.SDT_database_d1_accountId = ""
        process.env.SDT_database_d1_databaseId = ""
        process.env.SDT_database_d1_apiToken = ""
        resetSettings()
        await closeDatabase()
        try {
            await expect(pingDatabase()).rejects.toThrow("database.d1.accountId")
            expect(existsSync(file)).toBe(false)
        } finally {
            delete process.env.APP_ENV
            process.env.SDT_database_sqlite_path = path.join(dir, "test.sqlite")
            resetSettings()
            await closeDatabase()
        }
    })

    test("promo expiry can be retried, and a current subscription keeps its schedules", async () => {
        const now = new Date("2026-06-02T00:00:00.000Z")
        const createdAt = new Date("2026-01-01T00:00:00.000Z")
        const endsAt = new Date("2026-06-01T00:00:00.000Z")
        const plans = ["plus", "max"]
        const statuses = ["active", "trialing", "past_due", "scheduled_cancel"]
        const familyId = createId()
        const childId = createId()
        const scheduled: ChildConfig = {...config, schedules: [{id: "sch_1", name: "Night", days: ["sun"], start: "20:00", end: "21:00", action: "block_all", apps: []}]}
        await insertFamily({_id: familyId, name: "Promo", ownerUserId: createId(), timezone: "UTC", plan: "plus", promoEndsAt: endsAt, createdAt, updatedAt: createdAt})
        await insertChild({_id: childId, familyId, name: "Ada", color: "#2f5bea", config: scheduled, createdAt, updatedAt: createdAt})
        const pending = async () => (await listFamiliesPendingPromoExpiry(endsAt)).some((family) => family._id === familyId)
        expect(await pending()).toBe(true)
        expect(await claimPromoExpiry(familyId, endsAt, now)).toBe(true)
        expect(await claimPromoExpiry(familyId, endsAt, new Date(now.getTime() + 1000))).toBe(false)
        expect(await pending()).toBe(true)
        await releasePromoExpiryClaim(familyId, now, now)
        const stale = new Date(now.getTime() - promoExpiryClaimLeaseMs - 1000)
        expect(await claimPromoExpiry(familyId, endsAt, stale)).toBe(true)
        expect(await claimPromoExpiry(familyId, endsAt, now)).toBe(true)
        expect(await completePromoExpiry(familyId, endsAt, stale, now)).toBe(false)
        expect(await completePromoExpiry(familyId, endsAt, now, now)).toBe(true)
        expect(await pending()).toBe(false)
        expect(await claimPromoExpiry(familyId, endsAt, now)).toBe(false)

        expect(await clearSchedulesIfUnentitled(familyId, plans, statuses, now, true)).toBe(1)
        expect((await getChild(childId))?.config.schedules).toEqual([])
        await updateChild(childId, {config: scheduled, updatedAt: now})
        await updateFamily(familyId, {plan: "plus", stripeSubscriptionStatus: "active", updatedAt: now})
        expect(await clearSchedulesIfUnentitled(familyId, plans, statuses, now, true)).toBe(0)
        expect((await getChild(childId))?.config.schedules).toHaveLength(1)
        await updateFamily(familyId, {stripeSubscriptionStatus: "scheduled_cancel", updatedAt: now})
        expect(await clearSchedulesIfUnentitled(familyId, plans, statuses, now, true)).toBe(0)
        await updateFamily(familyId, {stripeSubscriptionStatus: "canceled", updatedAt: now})
        expect(await clearSchedulesIfUnentitled(familyId, plans, statuses, now, true)).toBe(1)
        expect((await getChild(childId))?.config.schedules).toEqual([])

        await updateChild(childId, {config: scheduled, updatedAt: now})
        const claimedAt = new Date(now.getTime() + 1000)
        await execute(`UPDATE families SET promo_expired_at = NULL WHERE id = ?`, [familyId])
        expect(await claimPromoExpiry(familyId, endsAt, claimedAt)).toBe(true)
        await execute(`UPDATE families SET promo_ends_at = ?, promo_expiry_claimed_at = NULL WHERE id = ?`, ["2026-07-01T00:00:00.000Z", familyId])
        expect(await claimPromoExpiry(familyId, endsAt, now)).toBe(false)
        expect(await clearSchedulesIfUnentitled(familyId, plans, statuses, now, true, {endsAt, claimedAt})).toBe(0)
        expect(await clearSchedulesIfUnentitled(familyId, plans, statuses, now, true)).toBe(0)
        expect(await completePromoExpiry(familyId, endsAt, claimedAt, now)).toBe(false)
        expect((await getChild(childId))?.config.schedules).toHaveLength(1)

        // Fill the effective plan's device allowance; pending devices do not count toward coverage.
        const family = (await getFamily(familyId))!
        const device = (status: "pending" | "active") =>
            insertDevice({
                _id: createId(),
                familyId,
                childId,
                name: createId(),
                platform: "android",
                status,
                protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
                apps: [],
                allowAllAppsUntil: null,
                createdAt: now,
                updatedAt: now
            })
        for (let index = 0; index < planLimits(family).devicesPerChild; index++) {
            await device("active")
        }
        await device("pending")
        expect(await countUnprotectedDevices(family)).toBe(0)
        await device("active")
        expect(await countUnprotectedDevices(family)).toBe(1)
    })
})

describe("heartbeat missingPermissions", () => {
    test("omission preserves the stored report and [] clears it", async () => {
        const now = new Date()
        const familyId = createId()
        const userId = createId()
        const childId = createId()
        const deviceId = createId()
        await insertFamily({_id: familyId, name: "Family", ownerUserId: userId, timezone: "UTC", plan: "free", createdAt: now, updatedAt: now})
        await insertUser({_id: userId, email: `${userId}@example.com`, familyId, providers: [], createdAt: now, updatedAt: now})
        await insertChild({_id: childId, familyId, name: "Ada", color: "#2f5bea", config, createdAt: now, updatedAt: now})
        await insertDevice({
            _id: deviceId,
            familyId,
            childId,
            name: "Phone",
            platform: "ios",
            status: "active",
            protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
            apps: [],
            createdAt: now,
            updatedAt: now
        })

        const beat = (missing?: string[]) => ({at: now, ...(missing === undefined ? {} : {missingPermissions: missing as never})})
        await updateDevice(deviceId, {lastHeartbeat: beat(["notifications", "location"])})
        expect((await getDevice(deviceId))?.lastHeartbeat?.missingPermissions).toEqual(["notifications", "location"])

        await updateDevice(deviceId, {lastHeartbeat: beat()})
        expect((await getDevice(deviceId))?.lastHeartbeat?.missingPermissions).toEqual(["notifications", "location"])

        await updateDevice(deviceId, {lastHeartbeat: beat([])})
        expect((await getDevice(deviceId))?.lastHeartbeat?.missingPermissions).toEqual([])

        await updateDevice(deviceId, {lastHeartbeat: beat()})
        expect((await getDevice(deviceId))?.lastHeartbeat?.missingPermissions).toEqual([])

        const otherId = createId()
        await insertDevice({
            _id: otherId,
            familyId,
            childId,
            name: "PC",
            platform: "windows",
            status: "active",
            protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
            apps: [],
            createdAt: now,
            updatedAt: now
        })
        await updateDevice(otherId, {lastHeartbeat: beat()})
        const other = await getDevice(otherId)
        expect("missingPermissions" in (other?.lastHeartbeat ?? {})).toBe(false)

        await updateDevice(deviceId, {lastHeartbeat: {...beat(), dnsMode: "vpn"}})
        expect((await getDevice(deviceId))?.lastHeartbeat?.dnsMode).toBe("vpn")
        await updateDevice(deviceId, {lastHeartbeat: {...beat(), dnsMode: "private_dns"}})
        expect((await getDevice(deviceId))?.lastHeartbeat?.dnsMode).toBe("private_dns")
        await updateDevice(deviceId, {lastHeartbeat: {...beat(), dnsMode: "none"}})
        expect((await getDevice(deviceId))?.lastHeartbeat?.dnsMode).toBe("none")
    })

    test("time bonuses never exceed the period or daily limits", async () => {
        const childId = createId()
        const limits = {periodStart: "2026-11-01", periodEnd: "2026-11-30", perPeriod: 3, perDay: 2}
        const use = (date: string) => insertBonusUseWithinLimits({id: createId(), familyId: createId(), childId, deviceId: createId(), date, minutes: 30, createdAt: new Date()}, limits)
        expect(await use("2026-11-05")).toBe(true)
        expect(await use("2026-11-05")).toBe(true)
        expect(await use("2026-11-05")).toBe(false)
        expect(await use("2026-11-06")).toBe(true)
        expect(await use("2026-11-07")).toBe(false)
        // A new period starts from zero again.
        expect(await insertBonusUseWithinLimits({id: createId(), familyId: createId(), childId, deviceId: createId(), date: "2026-12-01", minutes: 30, createdAt: new Date()}, {...limits, periodStart: "2026-12-01", periodEnd: "2026-12-31"})).toBe(
            true
        )
        expect(await countBonusUses(childId, "2026-11-01", "2026-11-30", "2026-11-05")).toEqual({inPeriod: 3, onDate: 2})
    })

    test("a retried time request reuses the pending one after guardians turn requests off", async () => {
        const now = new Date()
        const family = {_id: createId(), ownerUserId: createId(), name: "Requests", timezone: "UTC", plan: "max" as const, stripeSubscriptionStatus: "active", createdAt: now, updatedAt: now}
        const bonuses = {count: 5, period: "month" as const, minutes: 30, maxPerDay: 2, timeRequests: true}
        const child = {_id: createId(), familyId: family._id, name: "Ada", color: "#2f5bea", config: {...config, bonuses}, createdAt: now, updatedAt: now}
        const other = {...child, _id: createId(), name: "Ben"}
        const device = {
            _id: createId(),
            familyId: family._id,
            childId: child._id,
            name: "Tablet",
            platform: "android" as const,
            status: "active" as const,
            protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
            apps: [],
            createdAt: now,
            updatedAt: now
        }
        await insertFamily(family)
        await insertChild(child)
        await insertChild(other)
        await insertDevice(device)
        const otherDevice = {...device, _id: createId(), childId: other._id}
        await insertDevice(otherDevice)
        const minutes = getSettings().screenTime.extraTimePresets[0]!

        const first = await createTimeRequest(family, child, device, minutes)
        expect(first.created).toBe(true)

        const disabled = {...config, bonuses: {...bonuses, timeRequests: false}}
        await updateChild(child._id, {config: disabled, updatedAt: new Date()})
        await updateChild(other._id, {config: disabled, updatedAt: new Date()})
        const retry = await createTimeRequest(family, {...child, config: disabled}, device, minutes)
        expect(retry).toMatchObject({created: false, token: null})
        expect(retry.request._id).toBe(first.request._id)
        // A retry from a device that lost plan coverage (e.g. second child after downgrading to Free) also stays idempotent.
        const secondChild = {...other, config}
        await updateChild(secondChild._id, {config, updatedAt: new Date()})
        const coveredSecond = await createTimeRequest({...family, plan: "max", stripeSubscriptionStatus: "active"}, secondChild, otherDevice, minutes)
        expect(coveredSecond.created).toBe(true)
        const uncoveredRetry = await createTimeRequest({...family, plan: "free", stripeSubscriptionStatus: undefined}, secondChild, otherDevice, minutes)
        expect(uncoveredRetry).toMatchObject({created: false, token: null})
        expect(uncoveredRetry.request._id).toBe(coveredSecond.request._id)
        // A new request is still refused while requests are off.
        const third = {_id: createId(), familyId: family._id, name: "Lin", color: "#1971c2", config: disabled, createdAt: new Date(now.getTime() + 2000), updatedAt: now}
        const thirdDevice = {...device, _id: createId(), childId: third._id}
        await insertChild(third)
        await insertDevice(thirdDevice)
        const warn = spyOn(logger, "warn")
        try {
            await expect(createTimeRequest({...family, plan: "max", stripeSubscriptionStatus: "active"}, third, thirdDevice, minutes)).rejects.toMatchObject({statusCode: 409})
            expect(warn).toHaveBeenCalledWith("TimeRequests.create", `Device ${thirdDevice._id}`, "Time requests are disabled")
        } finally {
            warn.mockRestore()
        }
    })

    test("stale time requests and bonus uses do not grant or request time", async () => {
        const now = new Date()
        const family = {_id: createId(), ownerUserId: createId(), name: "Free family", timezone: "UTC", plan: "free" as const, createdAt: now, updatedAt: now}
        const bonuses = {count: 2, period: "week" as const, minutes: 30, maxPerDay: 1, timeRequests: true}
        const child = {_id: createId(), familyId: family._id, name: "Ada", color: "#2f5bea", config: {...config, bonuses}, createdAt: now, updatedAt: now}
        const device = {
            _id: createId(),
            familyId: family._id,
            childId: child._id,
            name: "Phone",
            platform: "android" as const,
            status: "active" as const,
            protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
            createdAt: now,
            updatedAt: now
        }
        const uncovered = {...device, _id: createId(), name: "Tablet", createdAt: new Date(now.getTime() + 1000)}
        await insertFamily(family)
        await insertChild(child)
        await insertDevice(device)
        await insertDevice(uncovered)
        const presets = getSettings().screenTime.extraTimePresets
        const minutes = presets[0]!
        const obsoletePreset = Math.max(...presets) + 1
        const warn = spyOn(logger, "warn")
        try {
            await expect(createTimeRequest(family, child, uncovered, minutes)).rejects.toMatchObject({statusCode: 403})
            expect(warn).toHaveBeenCalledWith("TimeRequests.create", `Device ${uncovered._id}`, "Device is not covered by the plan")
            await expect(createTimeRequest(family, child, device, obsoletePreset)).rejects.toMatchObject({statusCode: 400})
            expect(warn).toHaveBeenCalledWith("TimeRequests.create", `Device ${device._id}`, `Unsupported time preset: ${obsoletePreset} minutes`)
            await expect(useBonus(family, child, device, null)).rejects.toMatchObject({statusCode: 400})
            expect(warn).toHaveBeenCalledWith("Bonuses.use", `Device ${device._id}`, "Time bonuses are unavailable")
            await useBonus(family, child, device, bonuses)
            await expect(useBonus(family, child, device, bonuses)).rejects.toMatchObject({statusCode: 409})
            expect(warn).toHaveBeenCalledWith("Bonuses.use", `Device ${device._id}`, "Daily bonus limit reached")
            await useBonus(family, child, device, {...bonuses, maxPerDay: 2})
            await expect(useBonus(family, child, device, bonuses)).rejects.toMatchObject({statusCode: 409})
            expect(warn).toHaveBeenCalledWith("Bonuses.use", `Device ${device._id}`, "Bonus period limit reached")
            await expect(createTimeRequest(family, child, device, minutes)).rejects.toMatchObject({statusCode: 409})
            expect(warn).toHaveBeenCalledWith("TimeRequests.create", `Device ${device._id}`, "Bonus period limit reached")
            expect((await childTimeline(family._id, child._id, {}, 10)).map((entry) => entry.type)).toEqual(["bonus_used", "bonus_used"])
        } finally {
            warn.mockRestore()
        }
    })
})

describe("stale device reports", () => {
    test("device handlers log invalid data without persisting it", async () => {
        const now = new Date()
        const familyId = createId()
        const childId = createId()
        const deviceId = createId()
        const token = "test-device-token"
        await insertFamily({_id: familyId, name: "Family", ownerUserId: createId(), timezone: "UTC", plan: "free", createdAt: now, updatedAt: now})
        await insertChild({_id: childId, familyId, name: "Ada", color: "#2f5bea", config, createdAt: now, updatedAt: now})
        await insertDevice({
            _id: deviceId,
            familyId,
            childId,
            name: "Phone",
            platform: "ios",
            status: "active",
            tokenHash: hashSecret(token),
            protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
            createdAt: now,
            updatedAt: now
        })
        const nitro = {
            defineEventHandler: (handler: unknown) => handler,
            readValidatedBody: async (event: {body: unknown}, parse: (body: unknown) => unknown) => parse(event.body),
            getHeader: (_event: unknown, name: string) => (name === "authorization" ? `Bearer ${token}` : undefined),
            getRouterParam: (event: {id?: string}) => event.id,
            setResponseStatus: (event: {status?: number}, status: number) => {
                event.status = status
            }
        }
        const globals = globalThis as Record<string, unknown>
        const previous = Object.keys(nitro).map((key) => [key, Object.hasOwn(globals, key), globals[key]] as const)
        Object.assign(globals, nitro)
        const warn = spyOn(logger, "warn")
        try {
            const {default: heartbeat} = await import("../server/api/device/heartbeat.post")
            const {default: location} = await import("../server/api/device/location.post")
            const {default: events} = await import("../server/api/device/events.post")
            const {default: protection} = await import("../server/api/device/protection.post")
            const {default: ack} = await import("../server/api/device/commands/[id]/ack.post")
            const event = (body: unknown) => ({body}) as unknown as Parameters<typeof heartbeat>[0]
            const date = localDate(now, "UTC")
            const baseHeartbeat = {date, usedSecondsToday: 0}
            const appUsage = [{appId: "test-app", usedSeconds: 1}]
            const fix = {trigger: "auto", latitude: 52, longitude: 13}
            const wifi = {type: "wifi_connected", at: now, data: {ssid: "private-network"}}

            await heartbeat(event({...baseHeartbeat, appUsage: []}))
            expect(warn).not.toHaveBeenCalled()
            await heartbeat(event({...baseHeartbeat, appUsage, appUsageChildId: createId()}))
            expect(await listTopAppUsage(childId, date, date)).toEqual([])
            expect(warn).toHaveBeenCalledWith("Device.heartbeat", `Device ${deviceId}`, "Ignoring app usage for an unknown or different child")
            await heartbeat(event({...baseHeartbeat, appUsage, appUsageChildId: childId}))
            expect(await listTopAppUsage(childId, date, date)).toEqual(appUsage)

            expect(await location(event(fix))).toEqual({ok: true, ignored: true, reason: "plan"})
            expect(warn).toHaveBeenCalledWith("Device.location", `Device ${deviceId}`, "Ignoring automatic location: plan")
            await updateFamily(familyId, {plan: "max", stripeSubscriptionStatus: "active", updatedAt: now})
            await updateChild(childId, {config: {...config, privacyMode: true}, updatedAt: now})
            expect(await location(event(fix))).toEqual({ok: true, ignored: true, reason: "privacy_mode"})
            expect(warn).toHaveBeenCalledWith("Device.location", `Device ${deviceId}`, "Ignoring automatic location: privacy_mode")
            expect((await getDevice(deviceId))?.lastLocation).toBeUndefined()

            await heartbeat(event({...baseHeartbeat, appUsage: [{appId: "private-app", usedSeconds: 1}], foregroundApp: "private-app", network: {type: "wifi", ssid: "private-network"}}))
            expect(warn).toHaveBeenCalledWith("Device.heartbeat", `Device ${deviceId}`, "Ignoring telemetry disabled by privacy mode")
            expect(await listTopAppUsage(childId, date, date)).toEqual(appUsage)
            expect((await getDevice(deviceId))?.lastHeartbeat?.foregroundApp).toBeUndefined()
            expect((await getDevice(deviceId))?.lastHeartbeat?.network).toBeUndefined()

            const reports = event({
                events: [
                    wifi,
                    {type: "app_used", at: now, data: {appId: "private-app"}},
                    {type: "setting_changed", at: now, data: {setting: "wifi", state: "on"}},
                    {type: "protection_disabled", at: now, data: {method: "code"}},
                    {type: "protection_enabled", at: now, data: {method: "auto"}},
                    {type: "protection_disabled", at: now, data: {method: "authorization_revoked"}}
                ]
            })
            expect(await events(reports)).toEqual({accepted: 1})
            expect(reports).toHaveProperty("status", 202)
            expect(warn).toHaveBeenCalledWith("Device.events", `Device ${deviceId}`, "Ignoring 4 unsupported events")
            expect(warn).toHaveBeenCalledWith("Events.record", `Device ${deviceId}`, "Ignoring events disabled by privacy mode (1)")
            expect((await getDevice(deviceId))?.lastSsid).toBeUndefined()
            expect(await events(event({events: [wifi]}))).toEqual({accepted: 0})
            expect((await childTimeline(familyId, childId, {}, 10)).map((entry) => entry.type)).toEqual(["protection_disabled"])

            const minutes = Math.max(...getSettings().screenTime.reactivatePresets) + 1
            await expect(protection(event({active: false, method: "code", reactivateAfterMinutes: minutes}))).rejects.toMatchObject({statusCode: 400})
            expect(warn).toHaveBeenCalledWith("Protection.disable", `Device ${deviceId}`, `Unsupported reactivation preset: ${minutes}`)
            expect((await getDevice(deviceId))?.protection.active).toBe(true)
            const commandId = createId()
            await expect(ack(Object.assign(event({result: "ok"}), {id: commandId}))).rejects.toMatchObject({statusCode: 404})
            expect(warn).toHaveBeenCalledWith("Commands.ack", `Device ${deviceId}`, `Ignoring acknowledgement for unknown command ${commandId}`)
        } finally {
            warn.mockRestore()
            for (const [key, existed, value] of previous) {
                if (existed) globals[key] = value
                else delete globals[key]
            }
        }
    })
})

describe("notifications", () => {
    test("filters the shared notification history by each guardian's level before paging", async () => {
        const now = new Date()
        const family = {_id: createId(), timezone: "UTC"}
        const allUserId = createId()
        const importantUserId = createId()
        await insertFamily({...family, name: "Family", ownerUserId: allUserId, plan: "free", createdAt: now, updatedAt: now})
        await insertUser({_id: allUserId, email: `${allUserId}@example.com`, familyId: family._id, providers: [], preferences: {notificationLevel: "all"}, createdAt: now, updatedAt: now})
        await insertUser({_id: importantUserId, email: `${importantUserId}@example.com`, familyId: family._id, providers: [], preferences: {notificationLevel: "important"}, createdAt: now, updatedAt: now})

        const allLevel = (await getUser(allUserId))?.preferences?.notificationLevel
        const importantLevel = (await getUser(importantUserId))?.preferences?.notificationLevel
        const important: NotificationType[] = ["protection_tampered", "device_paired", "plan_changed", "member_joined", "ai_advice_disabled"]
        const routine: NotificationType[] = ["time_requested", "bonus_used", "protection_paused", "time_request_decided"]
        const types = [...routine, ...important]
        const insert = (type: NotificationType) => insertNotification({_id: createId(), familyId: family._id, type, title: type, message: type, createdAt: new Date(now.getTime() - types.indexOf(type))})
        for (const type of routine) await insert(type)
        expect(await listFamilyNotifications(family, "en", {level: importantLevel})).toEqual([])
        for (const type of important) await insert(type)

        expect((await listFamilyNotifications(family, "en", {level: allLevel})).map(({type}) => type)).toEqual(types)
        expect((await listFamilyNotifications(family, "en")).map(({type}) => type)).toEqual(types)
        expect((await listFamilyNotifications(family, "en", {level: importantLevel})).map(({type}) => type)).toEqual(important)
        const [first] = await listFamilyNotifications(family, "en", {limit: 1, level: importantLevel})
        expect(first?.type).toBe("protection_tampered")
        const next = await listFamilyNotifications(family, "en", {level: importantLevel, before: new Date(first!.createdAt), beforeId: first!.id})
        expect(next.map(({type}) => type)).toEqual(important.slice(1))
        await markNotificationsRead(family._id, now, [first!.id])
        const unread = await listFamilyNotifications(family, "en", {level: importantLevel, unreadOnly: true})
        expect(unread.map(({type}) => type)).toEqual(important.slice(1))
        expect(await listNotifications(family._id, 50, undefined, undefined, false, [])).toEqual([])
    })

    test("marking important notifications as read leaves routine notifications unread for other guardians", async () => {
        const now = new Date()
        const family = {_id: createId(), timezone: "UTC"}
        const routineId = createId()
        const pairedId = createId()
        const tamperedId = createId()
        await insertNotification({_id: routineId, familyId: family._id, type: "time_requested", title: "Requested", message: "Requested", createdAt: now})
        await insertNotification({_id: pairedId, familyId: family._id, type: "device_paired", title: "Paired", message: "Paired", createdAt: now})
        await insertNotification({_id: tamperedId, familyId: family._id, type: "protection_tampered", title: "Tampered", message: "Tampered", createdAt: now})
        const unreadIds = async () => (await listFamilyNotifications(family, "en", {level: "all", unreadOnly: true})).map(({id}) => id).sort()

        await markNotificationsRead(family._id, now, undefined, [])
        expect(await unreadIds()).toEqual([routineId, pairedId, tamperedId].sort())

        await markFamilyNotificationsRead(family._id, [routineId, pairedId], "important")
        expect(await unreadIds()).toEqual([routineId, tamperedId].sort())

        await markFamilyNotificationsRead(family._id, undefined, "important")
        expect(await unreadIds()).toEqual([routineId])
        expect(await listFamilyNotifications(family, "en", {level: "important", unreadOnly: true})).toEqual([])

        await markFamilyNotificationsRead(family._id, undefined, "all")
        expect(await unreadIds()).toEqual([])
    })

    test("marks only the given ids read, pages with before and purges read after 60 days and unread after 180", async () => {
        const now = new Date()
        const familyId = createId()
        const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000)
        const add = (id: string, createdAt: Date) => insertNotification({_id: id, familyId, type: "device_paired", title: "Paired", message: "Paired", createdAt})
        await add("fresh", daysAgo(1))
        await add("read-recently", daysAgo(100))
        await add("read-long-ago", daysAgo(101))
        await add("unread-old", daysAgo(170))
        await add("unread-expired", daysAgo(181))

        await markNotificationsRead(familyId, daysAgo(10), ["read-recently"])
        await markNotificationsRead(familyId, daysAgo(61), ["read-long-ago"])
        await markNotificationsRead(familyId, now, [])
        expect((await listNotifications(familyId, 10)).filter((notification) => notification.readAt).map((notification) => notification._id)).toEqual(["read-recently", "read-long-ago"])
        expect((await listNotifications(familyId, 2, daysAgo(1))).map((notification) => notification._id)).toEqual(["read-recently", "read-long-ago"])

        await purgeExpired(now)
        expect((await listNotifications(familyId, 10)).map((notification) => notification._id)).toEqual(["fresh", "read-recently", "unread-old"])
    })

    test("pages notifications sharing a timestamp and lists unread ones only", async () => {
        const familyId = createId()
        const createdAt = new Date()
        for (const id of ["tie-a", "tie-b", "tie-c"]) {
            await insertNotification({_id: id, familyId, type: "device_paired", title: "Paired", message: "Paired", createdAt})
        }
        const first = await listNotifications(familyId, 2)
        expect(first.map((notification) => notification._id)).toEqual(["tie-c", "tie-b"])
        const next = await listNotifications(familyId, 2, first[1]!.createdAt, first[1]!._id)
        expect(next.map((notification) => notification._id)).toEqual(["tie-a"])

        await markNotificationsRead(familyId, new Date(), ["tie-c", "tie-b"])
        expect((await listNotifications(familyId, 10, undefined, undefined, true)).map((notification) => notification._id)).toEqual(["tie-a"])
    })
})

describe("child birthday and age-based defaults", () => {
    test("stores birthday, computes dynamic age and picks default daily limit by age", async () => {
        const now = new Date()
        const currentYear = now.getFullYear()
        const familyId = createId()
        const userId = createId()
        const family = {_id: familyId, name: "Birthday Family", ownerUserId: userId, plan: "max" as const, stripeSubscriptionStatus: "active", timezone: "UTC", createdAt: now, updatedAt: now}
        const user = {_id: userId, familyId, email: `${userId}@example.test`, name: "Parent", providers: [], createdAt: now, updatedAt: now}
        await insertFamily(family)
        await insertUser(user)
        const context = {user, family}

        const noAge = await createChildEntry(context, {name: "NoAge", color: "#2d6a4f"})
        expect(noAge.age).toBeUndefined()
        expect(noAge.config.dailyLimitMinutes.mon).toBe(30)

        const underEight = await createChildEntry(context, {name: "Young", birthYear: currentYear - 6, birthMonth: 1, color: "#2d6a4f"})
        expect(underEight.birthYear).toBe(currentYear - 6)
        expect(underEight.birthMonth).toBe(1)
        expect(underEight.age).toBe(6)
        expect(underEight.config.dailyLimitMinutes.mon).toBe(30)

        const underTwelve = await createChildEntry(context, {name: "Mid", birthYear: currentYear - 10, birthMonth: 1, color: "#2d6a4f"})
        expect(underTwelve.age).toBe(10)
        expect(underTwelve.config.dailyLimitMinutes.mon).toBe(45)

        const underSixteen = await createChildEntry(context, {name: "Teen", birthYear: currentYear - 14, birthMonth: 1, color: "#2d6a4f"})
        expect(underSixteen.age).toBe(14)
        expect(underSixteen.config.dailyLimitMinutes.mon).toBe(60)

        const storedTeen = (await getChild(underSixteen.id))!
        const updated = await updateChildEntry({} as never, context, storedTeen, {birthYear: currentYear - 9, birthMonth: 1})
        expect(updated.age).toBe(9)
        expect(updated.birthYear).toBe(currentYear - 9)
        expect(updated.birthMonth).toBe(1)

        const storedUpdated = (await getChild(underSixteen.id))!
        const cleared = await updateChildEntry({} as never, context, storedUpdated, {birthYear: null, birthMonth: null})
        expect(cleared.age).toBeUndefined()
        expect(cleared.birthYear).toBeUndefined()
        expect(cleared.birthMonth).toBeUndefined()

        // Legacy child with only static age keeps it when name/color or null birthday is saved unchanged.
        const legacyId = createId()
        await insertChild({_id: legacyId, familyId, name: "Legacy", age: 8, color: "#2d6a4f", config, createdAt: now, updatedAt: now})
        const legacyChild = (await getChild(legacyId))!
        const renamedLegacy = await updateChildEntry({} as never, context, legacyChild, {name: "Legacy Renamed", birthYear: null, birthMonth: null})
        expect(renamedLegacy.age).toBe(8)
        expect((await getChild(legacyId))?.age).toBe(8)

        // Setting a birthday on a legacy child replaces the static age.
        const withBirthday = await updateChildEntry({} as never, context, (await getChild(legacyId))!, {birthYear: currentYear - 7, birthMonth: 1})
        expect(withBirthday.age).toBe(7)
        expect((await getChild(legacyId))?.age).toBeUndefined()
    })

    test("recognizes SQLite and D1 duplicate column name errors from concurrent migrations", () => {
        expect(isDuplicateColumnError(new Error("duplicate column name: birth_year"))).toBe(true)
        expect(isDuplicateColumnError(new Error("D1_ERROR: duplicate column name: birth_month: SQLITE_ERROR"))).toBe(true)
        expect(isDuplicateColumnError(new Error("D1 query failed (500)"))).toBe(false)
    })
})

describe("manual device force-block", () => {
    test("blocks until the next planned schedule, clears on schedule start, and supports indefinite manual block", async () => {
        const now = new Date("2026-09-16T20:00:00.000Z")
        const familyId = createId()
        const userId = createId()
        const childId = createId()
        const deviceId = createId()
        const family = {_id: familyId, name: "Force Block Family", ownerUserId: userId, plan: "max" as const, stripeSubscriptionStatus: "active", timezone: "UTC", createdAt: now, updatedAt: now}
        const user = {_id: userId, familyId, email: `${userId}@example.test`, name: "Parent", providers: [], createdAt: now, updatedAt: now}
        const childConfig: ChildConfig = {
            ...config,
            windows: {
                mon: {start: "08:00", end: "21:00"},
                tue: {start: "08:00", end: "21:00"},
                wed: {start: "08:00", end: "21:00"},
                thu: {start: "08:00", end: "21:00"},
                fri: {start: "08:00", end: "21:00"},
                sat: {start: "08:00", end: "21:00"},
                sun: {start: "08:00", end: "21:00"}
            }
        }
        await insertFamily(family)
        await insertUser(user)
        await insertChild({_id: childId, familyId, name: "Kid", color: "#2d6a4f", config: childConfig, createdAt: now, updatedAt: now})
        await insertDevice({
            _id: deviceId,
            familyId,
            childId,
            name: "Kid Phone",
            platform: "android",
            status: "active",
            protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
            apps: [],
            allowAllAppsUntil: new Date("2026-09-17T00:00:00.000Z"),
            createdAt: now,
            updatedAt: now
        })
        const waitTasks: Promise<unknown>[] = []
        const mockEvent = {waitUntil: (promise: Promise<unknown>) => waitTasks.push(promise)} as never
        const context = {user, family}

        // Blocking at 20:00 UTC sets forceBlockedUntil to 21:00 UTC and clears allowAllAppsUntil.
        const blocked = await setDeviceForceBlock(mockEvent, context, (await getDevice(deviceId))!, true, now)
        await Promise.all(waitTasks)
        expect(blocked.forceBlocked).toBe(true)
        expect(blocked.forceBlockedUntil).toBe("2026-09-16T21:00:00.000Z")
        expect(blocked.allowAllAppsUntil).toBeUndefined()

        // Before 21:00, serializeDevice reports active; at 21:00, it lifts automatically.
        const stored = (await getDevice(deviceId))!
        expect(serializeDevice(stored, undefined, new Date("2026-09-16T20:30:00.000Z")).forceBlocked).toBe(true)
        expect(serializeDevice(stored, undefined, new Date("2026-09-16T21:00:00.000Z")).forceBlocked).toBe(false)

        // settleForceBlock clears the flag in the database once 21:00 passes.
        const settled = await settleForceBlock(stored, new Date("2026-09-16T21:00:00.000Z"))
        expect(settled).toEqual({forceBlocked: false, forceBlockedUntil: null})
        expect((await getDevice(deviceId))?.forceBlocked).toBe(false)
        expect((await getDevice(deviceId))?.forceBlockedUntil).toBeNull()

        // Without any planned windows/schedules, force-block stays active indefinitely until manually unblocked.
        await updateChild(childId, {config: {...config, windows: {mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null}, schedules: []}, updatedAt: now})
        const indefinite = await setDeviceForceBlock(mockEvent, context, (await getDevice(deviceId))!, true, now)
        await Promise.all(waitTasks)
        expect(indefinite.forceBlocked).toBe(true)
        expect(indefinite.forceBlockedUntil).toBeUndefined()

        const state = await buildDeviceState((await getDevice(deviceId))!, (await getChild(childId))!, family)
        expect(state.forceBlocked).toBe(true)
        expect(state.forceBlockedUntil).toBeNull()

        const unblocked = await setDeviceForceBlock(mockEvent, context, (await getDevice(deviceId))!, false, now)
        await Promise.all(waitTasks)
        expect(unblocked.forceBlocked).toBe(false)
        expect(unblocked.forceBlockedUntil).toBeUndefined()
    })

    test("blocking a paused device resumes protection, and devices the plan does not cover drop the block", async () => {
        const now = new Date()
        const familyId = createId()
        const userId = createId()
        const childId = createId()
        const coveredId = createId()
        const uncoveredId = createId()
        const family = {_id: familyId, name: "Paused Block Family", ownerUserId: userId, plan: "max" as const, stripeSubscriptionStatus: "active", timezone: "UTC", createdAt: now, updatedAt: now}
        const user = {_id: userId, familyId, email: `${userId}@example.test`, name: "Parent", providers: [], createdAt: now, updatedAt: now}
        await insertFamily(family)
        await insertUser(user)
        await insertChild({_id: childId, familyId, name: "Kid", color: "#2d6a4f", config, createdAt: now, updatedAt: now})
        const paused = {active: false, disabledAt: now, disabledBy: "code" as const, reactivateAt: new Date(now.getTime() + 60 * 60 * 1000)}
        await insertDevice({_id: coveredId, familyId, childId, name: "Phone", platform: "android", status: "active", protection: paused, apps: [], createdAt: new Date(now.getTime() - 2000), updatedAt: now})
        await insertDevice({_id: uncoveredId, familyId, childId, name: "Tablet", platform: "android", status: "active", protection: paused, apps: [], createdAt: new Date(now.getTime() - 1000), updatedAt: now})
        const waitTasks: Promise<unknown>[] = []
        const mockEvent = {waitUntil: (promise: Promise<unknown>) => waitTasks.push(promise)} as never
        const context = {user, family}

        // Block now on a paused device turns protection back on (a pause would override the block) and asks it to reactivate.
        const blocked = await setDeviceForceBlock(mockEvent, context, (await getDevice(coveredId))!, true, now)
        await Promise.all(waitTasks)
        expect(blocked.forceBlocked).toBe(true)
        expect(blocked.protection.active).toBe(true)
        expect((await getDevice(coveredId))?.protection.active).toBe(true)
        expect((await listPendingCommands(coveredId, 10)).map((command) => command.type)).toContain("reactivate")

        // After a downgrade to Free (one device per child), the second device is not covered: neither the
        // dashboard nor the device state show the stored block, and building the state clears it.
        await setDeviceForceBlock(mockEvent, context, (await getDevice(uncoveredId))!, true, now)
        await Promise.all(waitTasks)
        const downgraded = {...family, plan: "free" as const, stripeSubscriptionStatus: null}
        await updateFamily(familyId, {plan: "free", stripeSubscriptionStatus: null, updatedAt: now})
        const devices = await listFamilyDevices({user, family: downgraded})
        expect(devices.find((device) => device.id === coveredId)?.forceBlocked).toBe(true)
        expect(devices.find((device) => device.id === uncoveredId)?.forceBlocked).toBe(false)
        const state = await buildDeviceState((await getDevice(uncoveredId))!, (await getChild(childId))!, downgraded)
        expect(state.restricted).toBe(false)
        expect(state.forceBlocked).toBe(false)
        expect((await getDevice(uncoveredId))?.forceBlocked).toBe(false)
    })
})

describe("timeline retention", () => {
    test("defaults to 90 days, enforces Max for 180 days, filters reads and purges per family", async () => {
        const now = new Date()
        const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000)
        const mkFamily = async (plan: "free" | "plus" | "max", status?: string, promoEndsAt?: Date) => {
            const familyId = createId()
            const userId = createId()
            const childId = createId()
            const family = {_id: familyId, name: `Retention ${plan}`, ownerUserId: userId, plan, stripeSubscriptionStatus: status, promoEndsAt, timezone: "UTC", createdAt: now, updatedAt: now}
            const user = {_id: userId, familyId, email: `${userId}@example.test`, providers: [], createdAt: now, updatedAt: now}
            await insertFamily(family)
            await insertUser(user)
            await insertChild({_id: childId, familyId, name: "Kid", color: "#2d6a4f", config, createdAt: now, updatedAt: now})
            return {family, user, childId}
        }

        const free = await mkFamily("free")
        const max = await mkFamily("max", "active")
        const downgraded = await mkFamily("max", "active")
        const promoActive = await mkFamily("free", undefined, new Date(now.getTime() + 86_400_000))
        const promoExpired = await mkFamily("free", undefined, new Date(now.getTime() - 86_400_000))

        // Default is 90 days; Free cannot pick 180 days, but can pick 7 days.
        expect((await getFamily(free.family._id))?.timelineRetentionDays).toBe(90)
        await expect(updateFamilyDetails({user: free.user, family: free.family}, {timelineRetentionDays: 180})).rejects.toMatchObject({statusCode: 403})
        const updatedFree = await updateFamilyDetails({user: free.user, family: free.family}, {timelineRetentionDays: 7})
        expect(updatedFree.timelineRetentionDays).toBe(7)
        expect((await getFamily(free.family._id))?.timelineRetentionDays).toBe(7)

        // Max and active Max promo can pick 180 days.
        expect((await updateFamilyDetails({user: max.user, family: max.family}, {timelineRetentionDays: 180})).timelineRetentionDays).toBe(180)
        expect((await updateFamilyDetails({user: downgraded.user, family: downgraded.family}, {timelineRetentionDays: 180})).timelineRetentionDays).toBe(180)
        expect((await updateFamilyDetails({user: promoActive.user, family: promoActive.family}, {timelineRetentionDays: 180})).timelineRetentionDays).toBe(180)
        await updateFamily(downgraded.family._id, {plan: "plus", stripeSubscriptionStatus: "active", updatedAt: now})
        await updateFamily(promoExpired.family._id, {timelineRetentionDays: 180, updatedAt: now})

        const seed = async (familyId: string, childId: string) => {
            await recordEvents(familyId, childId, [
                {type: "extra_time", data: {tag: "d3"}, at: daysAgo(3)},
                {type: "extra_time", data: {tag: "d10"}, at: daysAgo(10)},
                {type: "extra_time", data: {tag: "d120"}, at: daysAgo(120)},
                {type: "extra_time", data: {tag: "d190"}, at: daysAgo(190)}
            ])
        }
        await Promise.all([
            seed(free.family._id, free.childId),
            seed(max.family._id, max.childId),
            seed(downgraded.family._id, downgraded.childId),
            seed(promoActive.family._id, promoActive.childId),
            seed(promoExpired.family._id, promoExpired.childId)
        ])

        // Reads with retentionDays hide older events even before purgeExpired runs.
        const freeRead = await childTimeline(free.family._id, free.childId, {retentionDays: 7}, 10, now)
        expect(freeRead.map((event) => event.data.tag)).toEqual(["d3"])

        await purgeExpired(now)

        const tags = async (familyId: string, childId: string) => (await childTimeline(familyId, childId, {}, 10, now)).map((event) => event.data.tag)
        expect(await tags(free.family._id, free.childId)).toEqual(["d3"])
        expect(await tags(max.family._id, max.childId)).toEqual(["d3", "d10", "d120"])
        expect(await tags(downgraded.family._id, downgraded.childId)).toEqual(["d3", "d10"])
        expect(await tags(promoActive.family._id, promoActive.childId)).toEqual(["d3", "d10", "d120"])
        expect(await tags(promoExpired.family._id, promoExpired.childId)).toEqual(["d3", "d10"])
    })

    test("purge caps inactive subscriptions at Free's window, not the stored paid plan's", async () => {
        process.env.SDT_plans_plus_timelineRetentionDays = "30"
        resetSettings()
        try {
            const now = new Date()
            const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000)
            const mkFamily = async (plan: "free" | "plus", status?: string, promoEndsAt?: Date) => {
                const familyId = createId()
                const childId = createId()
                await insertFamily({_id: familyId, name: `Cap ${plan}`, ownerUserId: createId(), plan, stripeSubscriptionStatus: status, promoEndsAt, timelineRetentionDays: 180, timezone: "UTC", createdAt: now, updatedAt: now})
                await insertChild({_id: childId, familyId, name: "Kid", color: "#2d6a4f", config, createdAt: now, updatedAt: now})
                await recordEvents(familyId, childId, [
                    {type: "extra_time", data: {tag: "d3"}, at: daysAgo(3)},
                    {type: "extra_time", data: {tag: "d40"}, at: daysAgo(40)},
                    {type: "extra_time", data: {tag: "d120"}, at: daysAgo(120)}
                ])
                return {familyId, childId}
            }
            const plusActive = await mkFamily("plus", "active")
            const plusCanceled = await mkFamily("plus", "canceled")
            const free = await mkFamily("free")
            const plusWithMaxPromo = await mkFamily("plus", "active", new Date(now.getTime() + 86_400_000))

            await purgeExpired(now)

            const tags = async ({familyId, childId}: {familyId: string; childId: string}) => (await childTimeline(familyId, childId, {}, 10, now)).map((event) => event.data.tag)
            expect(await tags(plusActive)).toEqual(["d3"])
            // Effectively Free: capped at Free's 90 days, not Plus's 30.
            expect(await tags(plusCanceled)).toEqual(["d3", "d40"])
            expect(await tags(free)).toEqual(["d3", "d40"])
            expect(await tags(plusWithMaxPromo)).toEqual(["d3", "d40", "d120"])
        } finally {
            delete process.env.SDT_plans_plus_timelineRetentionDays
            resetSettings()
        }
    })

    test("families that existed before the column keep 180 days until changed", async () => {
        const now = new Date()
        await execute(`ALTER TABLE families DROP COLUMN timeline_retention_days`)
        const familyId = createId()
        await execute(`INSERT INTO families (id, name, owner_user_id, timezone, plan, stripe_subscription_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [
            familyId,
            "Legacy Max",
            createId(),
            "UTC",
            "max",
            "active",
            now.toISOString(),
            now.toISOString()
        ])
        await execute(`DELETE FROM app_schema`)
        await closeDatabase()
        await ensureSchema()
        expect((await getFamily(familyId))?.timelineRetentionDays).toBe(180)
    })
})
