import {execute, one} from "./sql"

export type ChallengePurpose = "register" | "unlock"

export async function saveAppLockChallenge(sessionId: string, purpose: ChallengePurpose, challenge: string, expiresAt: Date) {
    await execute(
        `INSERT INTO app_lock_challenges (session_id, purpose, challenge, expires_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (session_id, purpose) DO UPDATE SET challenge = excluded.challenge, expires_at = excluded.expires_at`,
        [sessionId, purpose, challenge, expiresAt.toISOString()]
    )
}

export async function consumeAppLockChallenge(sessionId: string, purpose: ChallengePurpose, now = new Date()) {
    const row = await one<{challenge: string}>(`DELETE FROM app_lock_challenges WHERE session_id = ? AND purpose = ? AND expires_at > ? RETURNING challenge`, [sessionId, purpose, now.toISOString()])
    return row?.challenge
}

export function getAppLockCredential(sessionId: string) {
    return one<{credential_id: string; public_key: string; counter: number}>(`SELECT credential_id, public_key, counter FROM app_lock_credentials WHERE session_id = ?`, [sessionId])
}

export function insertAppLockCredential(sessionId: string, credentialId: string, publicKey: string, counter: number, hash: string, expiresAt: string) {
    return execute(
        `INSERT INTO app_lock_credentials (session_id, credential_id, public_key, counter, unlock_hash, unlock_expires_at)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (session_id) DO NOTHING`,
        [sessionId, credentialId, publicKey, counter, hash, expiresAt]
    )
}

export function unlockAppLock(sessionId: string, credentialId: string, counter: number, newCounter: number, hash: string, expiresAt: string) {
    return execute(
        `UPDATE app_lock_credentials SET counter = ?, unlock_hash = ?, unlock_expires_at = ?
         WHERE session_id = ? AND credential_id = ? AND counter = ?`,
        [newCounter, hash, expiresAt, sessionId, credentialId, counter]
    )
}

export function renewAppLock(sessionId: string, hash: string, now: string, expiresAt: string) {
    return execute(`UPDATE app_lock_credentials SET unlock_expires_at = ? WHERE session_id = ? AND unlock_hash = ? AND unlock_expires_at > ?`, [expiresAt, sessionId, hash, now])
}

export function lockAppLock(sessionId: string) {
    return execute(`UPDATE app_lock_credentials SET unlock_hash = NULL, unlock_expires_at = NULL WHERE session_id = ?`, [sessionId])
}

export function deleteAppLock(sessionId: string, hash: string, now: string) {
    return execute(`DELETE FROM app_lock_credentials WHERE session_id = ? AND unlock_hash = ? AND unlock_expires_at > ?`, [sessionId, hash, now])
}
