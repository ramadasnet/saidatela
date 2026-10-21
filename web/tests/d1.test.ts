// D1 SQL behavior that the screen-time and time-request flows depend on.
import {afterAll, beforeAll, describe, expect, test} from "bun:test"
import {existsSync, mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import path from "node:path"
import {createId} from "../server/data/ids"
import {
    compareAndSetChildConfig,
    deleteUsageByChild,
    findUserByProvider,
    getDevice,
    grantRequestMinutes,
    insertChild,
    insertDevice,
    insertFamily,
    insertTimeRequest,
    insertUser,
    listAppUsage,
    updateUserProfile,
    upsertAppUsage
} from "../server/data/records"
import {closeDatabase, execute, isUniqueViolation, pingDatabase} from "../server/data/sql"
import {resetSettings} from "../server/utils/settings"
import type {ChildConfig} from "../shared/types/domain"

const dir = mkdtempSync(path.join(tmpdir(), "saidatela-d1-"))
const previousAppEnv = process.env.APP_ENV

const config: ChildConfig = {
    dailyLimitMinutes: {mon: 60, tue: 60, wed: 60, thu: 60, fri: 60, sat: 60, sun: 60},
    windows: {mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null},
    holiday: null,
    apps: [],
    system: {settingsBlocked: false, storeBlocked: false},
    nextDns: null,
    schedules: []
}

beforeAll(async () => {
    delete process.env.APP_ENV
    process.env.SAIDATELA_database_localPath = path.join(dir, "test.sqlite")
    process.env.SAIDATELA_database_accountId = ""
    process.env.SAIDATELA_database_databaseId = ""
    process.env.SAIDATELA_database_apiToken = ""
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
    test("grants a time request once and keeps a single pending request per child and day", async () => {
        const now = new Date()
        const familyId = createId()
        const userId = createId()
        const childId = createId()
        const deviceId = createId()
        await insertFamily({_id: familyId, name: "Family", ownerUserId: userId, timezone: "UTC", plan: "free", createdAt: now, updatedAt: now})
        await insertUser({_id: userId, email: `${userId}@example.com`, familyId, providers: [], preferences: {mcpEnabled: false}, createdAt: now, updatedAt: now})
        await insertChild({_id: childId, familyId, name: "Ada", color: "#2f5bea", config, createdAt: now, updatedAt: now})
        await insertDevice({
            _id: deviceId,
            familyId,
            childId,
            name: "Tablet",
            platform: "android",
            status: "pending",
            protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
            pinConfigured: false,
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
        process.env.SAIDATELA_database_localPath = file
        process.env.SAIDATELA_database_accountId = ""
        process.env.SAIDATELA_database_databaseId = ""
        process.env.SAIDATELA_database_apiToken = ""
        resetSettings()
        await closeDatabase()
        try {
            await expect(pingDatabase()).rejects.toThrow("database.accountId")
            expect(existsSync(file)).toBe(false)
        } finally {
            delete process.env.APP_ENV
            process.env.SAIDATELA_database_localPath = path.join(dir, "test.sqlite")
            resetSettings()
            await closeDatabase()
        }
    })
})
