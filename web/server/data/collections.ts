// Provide typed MongoDB collections and create the indexes they require.
import type {Collection} from "mongodb"
import type {
    ChildDocument,
    DeactivationCodeDocument,
    DeviceCommandDocument,
    DeviceDocument,
    EventDocument,
    FamilyDocument,
    FamilyInviteDocument,
    LoginTokenDocument,
    NotificationDocument,
    OAuthTransactionDocument,
    SessionDocument,
    TimeRequestDocument,
    AppUsageDocument,
    UsageDayDocument,
    UserDocument,
    WebhookEventDocument
} from "~~/shared/types/domain"
import {getDatabase} from "../utils/database"
import logger from "../utils/logger"
import {getSettings} from "../utils/settings"

// Equality fields come before the date range so a per-app lookup does not scan every app in the period.
export const appUsageLookupIndex = {childId: 1, appId: 1, date: 1}

const collectionNames = {
    users: "users",
    families: "families",
    familyInvites: "familyInvites",
    sessions: "sessions",
    loginTokens: "loginTokens",
    oauthTransactions: "oauthTransactions",
    children: "children",
    devices: "devices",
    usageDays: "usageDays",
    appUsage: "appUsage",
    deviceCommands: "deviceCommands",
    deactivationCodes: "deactivationCodes",
    timeRequests: "timeRequests",
    events: "events",
    notifications: "notifications",
    webhookEvents: "webhookEvents"
} as const

export interface Collections {
    users: Collection<UserDocument>
    families: Collection<FamilyDocument>
    familyInvites: Collection<FamilyInviteDocument>
    sessions: Collection<SessionDocument>
    loginTokens: Collection<LoginTokenDocument>
    oauthTransactions: Collection<OAuthTransactionDocument>
    children: Collection<ChildDocument>
    devices: Collection<DeviceDocument>
    usageDays: Collection<UsageDayDocument>
    appUsage: Collection<AppUsageDocument>
    deviceCommands: Collection<DeviceCommandDocument>
    deactivationCodes: Collection<DeactivationCodeDocument>
    timeRequests: Collection<TimeRequestDocument>
    events: Collection<EventDocument>
    notifications: Collection<NotificationDocument>
    webhookEvents: Collection<WebhookEventDocument>
}

// Return the application's typed collection handles.
export async function collections(): Promise<Collections> {
    const database = await getDatabase()
    return {
        users: database.collection<UserDocument>(collectionNames.users),
        families: database.collection<FamilyDocument>(collectionNames.families),
        familyInvites: database.collection<FamilyInviteDocument>(collectionNames.familyInvites),
        sessions: database.collection<SessionDocument>(collectionNames.sessions),
        loginTokens: database.collection<LoginTokenDocument>(collectionNames.loginTokens),
        oauthTransactions: database.collection<OAuthTransactionDocument>(collectionNames.oauthTransactions),
        children: database.collection<ChildDocument>(collectionNames.children),
        devices: database.collection<DeviceDocument>(collectionNames.devices),
        usageDays: database.collection<UsageDayDocument>(collectionNames.usageDays),
        appUsage: database.collection<AppUsageDocument>(collectionNames.appUsage),
        deviceCommands: database.collection<DeviceCommandDocument>(collectionNames.deviceCommands),
        deactivationCodes: database.collection<DeactivationCodeDocument>(collectionNames.deactivationCodes),
        timeRequests: database.collection<TimeRequestDocument>(collectionNames.timeRequests),
        events: database.collection<EventDocument>(collectionNames.events),
        notifications: database.collection<NotificationDocument>(collectionNames.notifications),
        webhookEvents: database.collection<WebhookEventDocument>(collectionNames.webhookEvents)
    }
}

// MongoDB's IndexNotFound (code 27). Anything else, including a timeout or auth error, is real.
export function isMissingIndexError(error: unknown): boolean {
    if (!error || typeof error !== "object") {
        return false
    }
    const code = "code" in error ? error.code : undefined
    const codeName = "codeName" in error ? error.codeName : undefined
    return code === 27 || codeName === "IndexNotFound"
}

// Drop an index that may already be gone. Unexpected errors propagate.
export async function dropIndexIfPresent(drop: () => Promise<unknown>): Promise<void> {
    try {
        await drop()
    } catch (error) {
        if (!isMissingIndexError(error)) {
            throw error
        }
    }
}

// Ensure uniqueness, lookup and TTL indexes exist. TTL indexes are best effort because some
// MongoDB compatible layers do not support them; expired documents are also filtered in queries.
export async function ensureIndexes(): Promise<void> {
    const db = await collections()
    const retention = getSettings().devices
    const day = 60 * 60 * 24
    try {
        const names = (await db.appUsage.indexes()).map((index) => index.name)
        if (names.includes("childId_1_date_1_appId_1")) {
            await db.appUsage.dropIndex("childId_1_date_1_appId_1")
        }
    } catch (error) {
        logger.warn("Database.indexes", "Could not replace the app usage lookup index", error)
    }
    await Promise.all([
        db.users.createIndex({email: 1}, {unique: true}),
        db.users.createIndex({familyId: 1}),
        db.users.createIndex({"providers.provider": 1, "providers.externalId": 1}),
        db.families.createIndex({stripeCustomerId: 1}, {sparse: true}),
        db.families.createIndex({stripeSubscriptionId: 1}, {sparse: true}),
        db.familyInvites.createIndex({tokenHash: 1}, {unique: true}),
        db.familyInvites.createIndex({familyId: 1, email: 1}),
        db.sessions.createIndex({tokenHash: 1}, {unique: true}),
        db.loginTokens.createIndex({tokenHash: 1}, {unique: true}),
        db.oauthTransactions.createIndex({stateHash: 1}, {unique: true}),
        db.children.createIndex({familyId: 1}),
        db.devices.createIndex({familyId: 1, childId: 1}),
        db.devices.createIndex({tokenHash: 1}, {unique: true, sparse: true}),
        db.devices.createIndex({pairingCodeHash: 1}, {sparse: true}),
        db.usageDays.createIndex({childId: 1, date: 1}, {unique: true}),
        db.appUsage.createIndex({childId: 1, deviceId: 1, date: 1, appId: 1}, {unique: true}),
        db.appUsage.createIndex(appUsageLookupIndex),
        db.deviceCommands.createIndex({deviceId: 1, ackedAt: 1, createdAt: 1}),
        db.deactivationCodes.createIndex({deviceId: 1, codeHash: 1}),
        db.timeRequests.createIndex({tokenHash: 1}, {unique: true}),
        db.timeRequests.createIndex({familyId: 1, childId: 1, date: 1, status: 1}),
        db.timeRequests.createIndex({childId: 1, pendingDate: 1}, {unique: true, sparse: true}),
        // Idempotency markers: at most one command per device and request, one event per marker.
        db.deviceCommands.createIndex({dedupeKey: 1}, {unique: true, sparse: true}),
        db.events.createIndex({dedupeKey: 1}, {unique: true, sparse: true}),
        db.events.createIndex({familyId: 1, childId: 1, at: -1}),
        db.events.createIndex({deviceId: 1, at: -1}),
        db.notifications.createIndex({familyId: 1, createdAt: -1}),
        db.webhookEvents.createIndex({eventId: 1}, {unique: true})
    ])
    // Old command uniqueness (deviceId, timeRequestId) collided for commands without a request
    // id; replaced by the single field dedupeKey index above. A missing index is expected on a
    // fresh database. Any other drop failure must surface, or startup would report indexes ready
    // while the old unique index is still rejecting commands that have no request id.
    await dropIndexIfPresent(() => db.deviceCommands.dropIndex("deviceId_1_timeRequestId_1"))
    await Promise.allSettled([
        db.sessions.createIndex({expiresAt: 1}, {expireAfterSeconds: 0}),
        db.loginTokens.createIndex({expiresAt: 1}, {expireAfterSeconds: 0}),
        db.oauthTransactions.createIndex({expiresAt: 1}, {expireAfterSeconds: 0}),
        db.familyInvites.createIndex({expiresAt: 1}, {expireAfterSeconds: 0}),
        db.deactivationCodes.createIndex({expiresAt: 1}, {expireAfterSeconds: day}),
        db.timeRequests.createIndex({expiresAt: 1}, {expireAfterSeconds: day}),
        db.deviceCommands.createIndex({createdAt: 1}, {expireAfterSeconds: day * 7}),
        db.events.createIndex({at: 1}, {expireAfterSeconds: day * retention.eventsRetentionDays}),
        db.usageDays.createIndex({updatedAt: 1}, {expireAfterSeconds: day * retention.usageRetentionDays}),
        db.appUsage.createIndex({updatedAt: 1}, {expireAfterSeconds: day * retention.usageRetentionDays}),
        db.notifications.createIndex({createdAt: 1}, {expireAfterSeconds: day * 90}),
        db.webhookEvents.createIndex({processedAt: 1}, {expireAfterSeconds: day * 90})
    ])
}
