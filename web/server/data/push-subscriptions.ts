import {execute, query} from "./sql"

export interface PushSubscriptionKeys {
    p256dh: string
    auth: string
}

export async function savePushSubscription(userId: string, tokenHash: string, endpoint: string, keys: PushSubscriptionKeys): Promise<boolean> {
    const changes = await execute(
        `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth)
         SELECT ?, user_id, ?, ? FROM sessions
         WHERE token_hash = ? AND user_id = ? AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
        [endpoint, keys.p256dh, keys.auth, tokenHash, userId]
    )
    return changes > 0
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

// Join current membership and locale so family moves and language changes apply immediately.
export async function listFamilyPushSubscriptions(familyId: string) {
    const {rows} = await query<PushSubscriptionKeys & {endpoint: string; userId: string; locale: string | null}>(
        `SELECT s.endpoint, s.p256dh, s.auth, s.user_id AS userId, json_extract(u.preferences, '$.locale') AS locale
         FROM users u JOIN push_subscriptions s ON u.id = s.user_id WHERE u.family_id = ?`,
        [familyId]
    )
    return rows
}
