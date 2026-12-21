import type {NotificationLevel} from "~~/shared/types/domain"
import {execute, one, query} from "./sql"

export interface PushSubscriptionKeys {
    p256dh: string
    auth: string
}

export interface VapidKeyPair {
    publicKey: string
    privateKey: string
}

const VAPID_STATE_KEY = "vapid"
let cachedVapidKeys: Promise<VapidKeyPair> | null = null

// Shared VAPID key pair stored in D1 and cached in memory after first load.
export function getOrCreateVapidKeys(generate: () => VapidKeyPair): Promise<VapidKeyPair> {
    if (!cachedVapidKeys) {
        cachedVapidKeys = loadOrCreateVapidKeys(generate).catch((error) => {
            cachedVapidKeys = null
            throw error
        })
    }
    return cachedVapidKeys
}

export function resetVapidKeysCache(): void {
    cachedVapidKeys = null
}

async function loadOrCreateVapidKeys(generate: () => VapidKeyPair): Promise<VapidKeyPair> {
    const existing = await one<{value: string}>(`SELECT value FROM app_state WHERE key = ?`, [VAPID_STATE_KEY])
    if (existing) {
        return JSON.parse(existing.value) as VapidKeyPair
    }
    const created = generate()
    // INSERT OR IGNORE ensures concurrent instances converge on the first key pair written.
    await execute(`INSERT OR IGNORE INTO app_state (key, value, created_at) VALUES (?, ?, ?)`, [VAPID_STATE_KEY, JSON.stringify(created), new Date().toISOString()])
    const stored = await one<{value: string}>(`SELECT value FROM app_state WHERE key = ?`, [VAPID_STATE_KEY])
    if (!stored) {
        throw new Error("VAPID keys could not be stored")
    }
    return JSON.parse(stored.value) as VapidKeyPair
}

// Browsers a guardian can receive dashboard pushes on. Older registrations are pruned past this.
export const maxPushSubscriptionsPerUser = 10

export type PushSubscriptionSave = "saved" | "conflict" | "unauthorized"

// An endpoint already stored for another user is never taken over: the caller gets "conflict" and the
// browser must start a fresh subscription (a shared browser after the other account's cleanup failed).
export async function savePushSubscription(userId: string, tokenHash: string, endpoint: string, keys: PushSubscriptionKeys): Promise<PushSubscriptionSave> {
    const changes = await execute(
        `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth)
         SELECT ?, user_id, ?, ? FROM sessions
         WHERE token_hash = ? AND user_id = ? AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth
         WHERE push_subscriptions.user_id = excluded.user_id`,
        [endpoint, keys.p256dh, keys.auth, tokenHash, userId]
    )
    if (changes === 0) {
        const owner = await one<{userId: string}>(`SELECT user_id AS userId FROM push_subscriptions WHERE endpoint = ?`, [endpoint])
        return owner && owner.userId !== userId ? "conflict" : "unauthorized"
    }
    // Keep the saved endpoint and the newest others, so one account cannot fan notifications out without bound.
    await execute(
        `DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint <> ? AND rowid NOT IN (
            SELECT rowid FROM push_subscriptions WHERE user_id = ? AND endpoint <> ? ORDER BY rowid DESC LIMIT ?)`,
        [userId, endpoint, userId, endpoint, maxPushSubscriptionsPerUser - 1]
    )
    return "saved"
}

export async function hasPushSubscription(userId: string, endpoint: string): Promise<boolean> {
    const {rows} = await query(`SELECT 1 FROM push_subscriptions WHERE user_id = ? AND endpoint = ?`, [userId, endpoint])
    return rows.length > 0
}

export async function removePushSubscription(userId: string, endpoint: string, keys?: PushSubscriptionKeys): Promise<void> {
    await execute(`DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?${keys ? " AND p256dh = ? AND auth = ?" : ""}`, keys ? [userId, endpoint, keys.p256dh, keys.auth] : [userId, endpoint])
}

export async function removeSessionPushSubscription(tokenHash: string, endpoint: string): Promise<void> {
    await execute(`DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = (SELECT user_id FROM sessions WHERE token_hash = ?)`, [endpoint, tokenHash])
}

// Join current membership and preferences so family moves and preference changes apply immediately.
export async function listFamilyPushSubscriptions(familyId: string) {
    const {rows} = await query<PushSubscriptionKeys & {endpoint: string; userId: string; locale: string | null; notificationLevel: NotificationLevel | null}>(
        `SELECT s.endpoint, s.p256dh, s.auth, s.user_id AS userId, json_extract(u.preferences, '$.locale') AS locale, json_extract(u.preferences, '$.notificationLevel') AS notificationLevel
         FROM users u JOIN push_subscriptions s ON u.id = s.user_id WHERE u.family_id = ?`,
        [familyId]
    )
    return rows
}
