// D1 queries for every stored document. Writes that must happen once use UNIQUE constraints or a conditional UPDATE.
import type {
    ChildConfig,
    ChildDocument,
    DeviceCommandDocument,
    DeviceCommandType,
    DeviceDocument,
    EventDocument,
    FamilyDocument,
    FamilyInviteDocument,
    LoginTokenDocument,
    NotificationDocument,
    OAuthTransactionDocument,
    PlanId,
    SessionDocument,
    TimeRequestDocument,
    TimeRequestStatus,
    UsageDayDocument,
    UserDocument
} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {createId, jsonPath} from "./ids"
import {
    childFromRow,
    commandFromRow,
    deviceFromRow,
    deviceInsert,
    deviceSet,
    eventFromRow,
    familyFromRow,
    inviteFromRow,
    iso,
    jsonText,
    loginTokenFromRow,
    notificationFromRow,
    oauthFromRow,
    sessionFromRow,
    timeRequestFromRow,
    usageDayFromRow,
    userFromRow,
    type ChildRow,
    type DeviceCommandRow,
    type DevicePatch,
    type DeviceRow,
    type EventRow,
    type FamilyInviteRow,
    type FamilyRow,
    type LoginTokenRow,
    type NotificationRow,
    type OAuthTransactionRow,
    type SessionRow,
    type TimeRequestRow,
    type UsageDayRow,
    type UserRow
} from "./rows"
import {batch, execute, one, query, type SqlValue} from "./sql"

interface CountRow {
    count: number
}

interface IdRow {
    id: string
}

interface NameRow {
    id: string
    name: string
}

async function countOf(statement: string, params: SqlValue[]): Promise<number> {
    const row = await one<CountRow>(statement, params)
    return Number(row?.count ?? 0)
}

function placeholders(values: string[]): string {
    return values.map(() => "?").join(", ")
}

// ---- Users ----

export async function getUser(id: string): Promise<Doc<UserDocument> | null> {
    const row = await one<UserRow>(`SELECT * FROM users WHERE id = ?`, [id])
    return row ? userFromRow(row) : null
}

export async function findUserByEmail(email: string): Promise<Doc<UserDocument> | null> {
    const row = await one<UserRow>(`SELECT * FROM users WHERE email = ?`, [email])
    return row ? userFromRow(row) : null
}

export async function findUserByProvider(provider: string, externalId: string): Promise<Doc<UserDocument> | null> {
    const row = await one<UserRow>(`SELECT users.* FROM users, json_each(users.providers) AS entry WHERE json_extract(entry.value, '$.provider') = ? AND json_extract(entry.value, '$.externalId') = ? LIMIT 1`, [provider, externalId])
    return row ? userFromRow(row) : null
}

export async function findUserInFamily(id: string, familyId: string): Promise<Doc<UserDocument> | null> {
    const row = await one<UserRow>(`SELECT * FROM users WHERE id = ? AND family_id = ?`, [id, familyId])
    return row ? userFromRow(row) : null
}

export async function findFamilyMemberByEmail(email: string, familyId: string): Promise<Doc<UserDocument> | null> {
    const row = await one<UserRow>(`SELECT * FROM users WHERE email = ? AND family_id = ?`, [email, familyId])
    return row ? userFromRow(row) : null
}

export async function listUsersByFamily(familyId: string): Promise<Doc<UserDocument>[]> {
    const result = await query<UserRow>(`SELECT * FROM users WHERE family_id = ? ORDER BY created_at ASC`, [familyId])
    return result.rows.map(userFromRow)
}

export async function countUsers(familyId: string): Promise<number> {
    return countOf(`SELECT COUNT(*) AS count FROM users WHERE family_id = ?`, [familyId])
}

export async function insertUser(user: Doc<UserDocument>): Promise<void> {
    await execute(`INSERT INTO users (id, email, display_name, avatar_url, family_id, providers, preferences, created_at, updated_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        user._id,
        user.email,
        user.displayName ?? null,
        user.avatarUrl ?? null,
        user.familyId,
        jsonText(user.providers ?? []),
        jsonText(user.preferences ?? {mcpEnabled: false}),
        iso(user.createdAt),
        iso(user.updatedAt),
        user.lastLoginAt ? iso(user.lastLoginAt) : null
    ])
}

// Refresh profile fields and append a provider the account did not have yet.
export async function updateUserProfile(id: string, displayName: string | null, avatarUrl: string | null, providerJson: string | null, now: Date): Promise<void> {
    await execute(`UPDATE users SET display_name = ?, avatar_url = ?, updated_at = ?, providers = CASE WHEN ? = 1 THEN json_insert(providers, '$[#]', json(?)) ELSE providers END WHERE id = ?`, [
        displayName,
        avatarUrl,
        iso(now),
        providerJson ? 1 : 0,
        providerJson ?? "{}",
        id
    ])
}

export async function setUserFamily(id: string, familyId: string, now: Date): Promise<void> {
    await execute(`UPDATE users SET family_id = ?, updated_at = ? WHERE id = ?`, [familyId, iso(now), id])
}

export async function setLastLogin(id: string, at: Date): Promise<void> {
    await execute(`UPDATE users SET last_login_at = ? WHERE id = ?`, [iso(at), id])
}

// Remember the parent's language for emails and the dashboard.
export async function setUserLocale(id: string, locale: string, now: Date): Promise<void> {
    await execute(`UPDATE users SET preferences = json_set(COALESCE(preferences, '{}'), '$.locale', ?), updated_at = ? WHERE id = ?`, [locale, iso(now), id])
}

// Turn MCP on, or turn it off and bump the generation so existing assistant sessions stop matching.
export async function setMcpEnabled(id: string, enabled: boolean, now: Date): Promise<void> {
    if (enabled) {
        await execute(`UPDATE users SET preferences = json_set(COALESCE(preferences, '{}'), '$.mcpEnabled', json('true')), updated_at = ? WHERE id = ?`, [iso(now), id])
        return
    }
    await execute(`UPDATE users SET preferences = json_set(json_set(COALESCE(preferences, '{}'), '$.mcpEnabled', json('false')), '$.mcpGeneration', COALESCE(json_extract(preferences, '$.mcpGeneration'), 0) + 1), updated_at = ? WHERE id = ?`, [
        iso(now),
        id
    ])
}

// ---- Families ----

export async function getFamily(id: string): Promise<Doc<FamilyDocument> | null> {
    const row = await one<FamilyRow>(`SELECT * FROM families WHERE id = ?`, [id])
    return row ? familyFromRow(row) : null
}

export async function findFamilyByCreemCustomer(customerId: string): Promise<Doc<FamilyDocument> | null> {
    const row = await one<FamilyRow>(`SELECT * FROM families WHERE creem_customer_id = ?`, [customerId])
    return row ? familyFromRow(row) : null
}

export async function insertFamily(family: Doc<FamilyDocument>): Promise<void> {
    await execute(
        `INSERT INTO families (id, name, owner_user_id, timezone, plan, creem_customer_id, creem_subscription_id, creem_subscription_status, creem_product_id, plan_period_end, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            family._id,
            family.name,
            family.ownerUserId,
            family.timezone,
            family.plan,
            family.creemCustomerId ?? null,
            family.creemSubscriptionId ?? null,
            family.creemSubscriptionStatus ?? null,
            family.creemProductId ?? null,
            family.planPeriodEnd ? iso(family.planPeriodEnd) : null,
            iso(family.createdAt),
            iso(family.updatedAt)
        ]
    )
}

export interface FamilyPatch {
    name?: string
    timezone?: string
    plan?: PlanId
    creemCustomerId?: string | null
    creemSubscriptionId?: string | null
    creemSubscriptionStatus?: string | null
    creemProductId?: string | null
    creemReplacedSubscriptionId?: string | null
    planPeriodEnd?: Date | null
    updatedAt?: Date
}

// `ifSubscriptionId` makes the write conditional on the family still having that Creem subscription
// (null for none), so a writer working from an outdated copy cannot overwrite a newer subscription.
// Returns whether the family was updated.
export async function updateFamily(id: string, patch: FamilyPatch, ifSubscriptionId?: string | null): Promise<boolean> {
    const columns: string[] = []
    const params: SqlValue[] = []
    const add = (column: string, value: SqlValue | undefined) => {
        if (value === undefined) {
            return
        }
        columns.push(`${column} = ?`)
        params.push(value)
    }
    add("name", patch.name)
    add("timezone", patch.timezone)
    add("plan", patch.plan)
    add("creem_customer_id", patch.creemCustomerId)
    add("creem_subscription_id", patch.creemSubscriptionId)
    add("creem_subscription_status", patch.creemSubscriptionStatus)
    add("creem_product_id", patch.creemProductId)
    add("creem_replaced_subscription_id", patch.creemReplacedSubscriptionId)
    if (patch.planPeriodEnd !== undefined) {
        add("plan_period_end", patch.planPeriodEnd ? iso(patch.planPeriodEnd) : null)
    }
    if (patch.updatedAt) {
        add("updated_at", iso(patch.updatedAt))
    }
    if (!columns.length) {
        return false
    }
    params.push(id)
    let where = "id = ?"
    if (ifSubscriptionId !== undefined) {
        where += " AND creem_subscription_id IS ?"
        params.push(ifSubscriptionId)
    }
    return (await execute(`UPDATE families SET ${columns.join(", ")} WHERE ${where}`, params)) > 0
}

export async function deleteOwnedFamily(id: string, ownerUserId: string): Promise<void> {
    await execute(`DELETE FROM families WHERE id = ? AND owner_user_id = ?`, [id, ownerUserId])
}

// Families created before the promo ended that the promoExpiry job has not processed for that end yet.
export async function listFamiliesPendingPromoExpiry(endsAt: Date): Promise<Doc<FamilyDocument>[]> {
    const result = await query<FamilyRow>(`SELECT * FROM families WHERE created_at < ? AND (promo_expired_at IS NULL OR promo_expired_at != ?)`, [iso(endsAt), iso(endsAt)])
    return result.rows.map(familyFromRow)
}

// A crashed claim stays taken for this long. It is shorter than the hourly cron, so the next run can retry it.
export const promoExpiryClaimLeaseMs = 15 * 60 * 1000

// Take a retryable claim. This does not finish the family: completion is recorded only after the work succeeds.
// Returns false when another run holds a fresh claim or the family is already finished.
export async function claimPromoExpiry(id: string, endsAt: Date, now: Date): Promise<boolean> {
    const staleBefore = new Date(now.getTime() - promoExpiryClaimLeaseMs)
    const changes = await execute(`UPDATE families SET promo_expiry_claimed_at = ?, updated_at = ? WHERE id = ? AND (promo_expired_at IS NULL OR promo_expired_at != ?) AND (promo_expiry_claimed_at IS NULL OR promo_expiry_claimed_at <= ?)`, [
        iso(now),
        iso(now),
        id,
        iso(endsAt),
        iso(staleBefore)
    ])
    return changes === 1
}

// Record that the promo end was processed, and only while this run still holds the claim.
export async function completePromoExpiry(id: string, endsAt: Date, claimedAt: Date, now: Date): Promise<boolean> {
    const changes = await execute(`UPDATE families SET promo_expired_at = ?, promo_expiry_claimed_at = NULL, updated_at = ? WHERE id = ? AND promo_expiry_claimed_at = ? AND (promo_expired_at IS NULL OR promo_expired_at != ?)`, [
        iso(endsAt),
        iso(now),
        id,
        iso(claimedAt),
        iso(endsAt)
    ])
    return changes === 1
}

// Drop a claim after a failed attempt so the family can be retried without waiting out the lease.
export async function releasePromoExpiryClaim(id: string, claimedAt: Date, now: Date): Promise<void> {
    await execute(`UPDATE families SET promo_expiry_claimed_at = NULL, updated_at = ? WHERE id = ? AND promo_expiry_claimed_at = ?`, [iso(now), id, iso(claimedAt)])
}

// ---- Invites, sessions, login tokens, oauth ----

export async function countPendingInvites(familyId: string, now: Date): Promise<number> {
    return countOf(`SELECT COUNT(*) AS count FROM family_invites WHERE family_id = ? AND expires_at > ?`, [familyId, iso(now)])
}

export async function listInvites(familyId: string, now: Date): Promise<Doc<FamilyInviteDocument>[]> {
    const result = await query<FamilyInviteRow>(`SELECT * FROM family_invites WHERE family_id = ? AND expires_at > ? ORDER BY created_at ASC`, [familyId, iso(now)])
    return result.rows.map(inviteFromRow)
}

export async function deleteInvitesForEmail(familyId: string, email: string): Promise<void> {
    await execute(`DELETE FROM family_invites WHERE family_id = ? AND email = ?`, [familyId, email])
}

export async function insertInvite(invite: Doc<FamilyInviteDocument>): Promise<void> {
    await execute(`INSERT INTO family_invites (id, family_id, email, token_hash, invited_by_user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
        invite._id,
        invite.familyId,
        invite.email,
        invite.tokenHash,
        invite.invitedByUserId,
        iso(invite.createdAt),
        iso(invite.expiresAt)
    ])
}

export async function getInviteByTokenHash(tokenHash: string, now: Date): Promise<Doc<FamilyInviteDocument> | null> {
    const row = await one<FamilyInviteRow>(`SELECT * FROM family_invites WHERE token_hash = ? AND expires_at > ?`, [tokenHash, iso(now)])
    return row ? inviteFromRow(row) : null
}

export async function deleteInvite(id: string): Promise<void> {
    await execute(`DELETE FROM family_invites WHERE id = ?`, [id])
}

export async function deleteFamilyInvite(id: string, familyId: string): Promise<number> {
    return execute(`DELETE FROM family_invites WHERE id = ? AND family_id = ?`, [id, familyId])
}

export async function insertSession(session: Doc<SessionDocument>): Promise<void> {
    await execute(`INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, scope, mcp_generation) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
        session._id,
        session.userId,
        session.tokenHash,
        iso(session.createdAt),
        iso(session.expiresAt),
        session.scope ?? null,
        session.mcpGeneration ?? null
    ])
}

export async function deleteSession(id: string): Promise<void> {
    await execute(`DELETE FROM sessions WHERE id = ?`, [id])
}

export async function deleteSessionsForUser(userId: string): Promise<void> {
    await execute(`DELETE FROM sessions WHERE user_id = ?`, [userId])
}

export async function deleteMcpSessions(userId: string): Promise<number> {
    return execute(`DELETE FROM sessions WHERE user_id = ? AND scope = 'mcp'`, [userId])
}

export async function getSessionByTokenHash(tokenHash: string, now: Date): Promise<Doc<SessionDocument> | null> {
    const row = await one<SessionRow>(`SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?`, [tokenHash, iso(now)])
    return row ? sessionFromRow(row) : null
}

export async function deleteSessionByTokenHash(tokenHash: string): Promise<number> {
    return execute(`DELETE FROM sessions WHERE token_hash = ?`, [tokenHash])
}

export async function deleteLoginTokens(email: string): Promise<void> {
    await execute(`DELETE FROM login_tokens WHERE email = ?`, [email])
}

export async function insertLoginToken(token: Doc<LoginTokenDocument>): Promise<void> {
    await execute(`INSERT INTO login_tokens (id, email, token_hash, redirect, invite_token, timezone, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [
        token._id,
        token.email,
        token.tokenHash,
        token.redirect ?? null,
        token.inviteToken ?? null,
        token.timezone ?? null,
        iso(token.createdAt),
        iso(token.expiresAt)
    ])
}

export async function consumeLoginToken(tokenHash: string, now: Date): Promise<Doc<LoginTokenDocument> | null> {
    const row = await one<LoginTokenRow>(`DELETE FROM login_tokens WHERE token_hash = ? AND expires_at > ? RETURNING *`, [tokenHash, iso(now)])
    return row ? loginTokenFromRow(row) : null
}

export async function insertOAuthTransaction(transaction: Doc<OAuthTransactionDocument>): Promise<void> {
    await execute(`INSERT INTO oauth_transactions (id, state_hash, provider, code_verifier, nonce, redirect, invite_token, timezone, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        transaction._id,
        transaction.stateHash,
        transaction.provider,
        transaction.codeVerifier,
        transaction.nonce ?? null,
        transaction.redirect ?? null,
        transaction.inviteToken ?? null,
        transaction.timezone ?? null,
        iso(transaction.createdAt),
        iso(transaction.expiresAt)
    ])
}

export async function consumeOAuthTransaction(provider: string, stateHash: string, now: Date): Promise<Doc<OAuthTransactionDocument> | null> {
    const row = await one<OAuthTransactionRow>(`DELETE FROM oauth_transactions WHERE provider = ? AND state_hash = ? AND expires_at > ? RETURNING *`, [provider, stateHash, iso(now)])
    return row ? oauthFromRow(row) : null
}

// ---- Children ----

export async function insertChild(child: Doc<ChildDocument>): Promise<void> {
    await execute(`INSERT INTO children (id, family_id, name, color, config, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
        child._id,
        child.familyId,
        child.name,
        child.color,
        jsonText(child.config),
        iso(child.createdAt),
        iso(child.updatedAt)
    ])
}

export async function getChild(id: string): Promise<Doc<ChildDocument> | null> {
    const row = await one<ChildRow>(`SELECT * FROM children WHERE id = ?`, [id])
    return row ? childFromRow(row) : null
}

export async function getChildInFamily(id: string, familyId: string): Promise<Doc<ChildDocument> | null> {
    const row = await one<ChildRow>(`SELECT * FROM children WHERE id = ? AND family_id = ?`, [id, familyId])
    return row ? childFromRow(row) : null
}

export async function listChildren(familyId: string): Promise<Doc<ChildDocument>[]> {
    const result = await query<ChildRow>(`SELECT * FROM children WHERE family_id = ? ORDER BY created_at ASC`, [familyId])
    return result.rows.map(childFromRow)
}

export async function listChildIds(familyId: string): Promise<string[]> {
    const result = await query<IdRow>(`SELECT id FROM children WHERE family_id = ? ORDER BY created_at ASC, id ASC`, [familyId])
    return result.rows.map((row) => row.id)
}

export async function countChildren(familyId: string): Promise<number> {
    return countOf(`SELECT COUNT(*) AS count FROM children WHERE family_id = ?`, [familyId])
}

export async function updateChild(id: string, patch: {name?: string; color?: string; config?: ChildConfig; updatedAt: Date}): Promise<void> {
    const columns = ["updated_at = ?"]
    const params: SqlValue[] = [iso(patch.updatedAt)]
    if (patch.name) {
        columns.push("name = ?")
        params.push(patch.name)
    }
    if (patch.color) {
        columns.push("color = ?")
        params.push(patch.color)
    }
    if (patch.config) {
        columns.push("config = ?")
        params.push(jsonText(patch.config))
    }
    params.push(id)
    await execute(`UPDATE children SET ${columns.join(", ")} WHERE id = ?`, params)
}

// Compare-and-set on updated_at so overlapping config edits cannot clobber each other.
export async function compareAndSetChildConfig(id: string, expectedUpdatedAt: Date, config: ChildConfig, now: Date): Promise<boolean> {
    const changes = await execute(`UPDATE children SET config = ?, updated_at = ? WHERE id = ? AND updated_at = ?`, [jsonText(config), iso(now), id, iso(expectedUpdatedAt)])
    return changes === 1
}

export async function disableHoliday(id: string, now: Date): Promise<void> {
    await execute(`UPDATE children SET config = json_set(config, '$.holiday.enabled', json('false')), updated_at = ? WHERE id = ?`, [iso(now), id])
}

export async function listChildrenWithSchedules(familyId: string): Promise<string[]> {
    const result = await query<IdRow>(`SELECT id FROM children WHERE family_id = ? AND json_array_length(json_extract(config, '$.schedules')) > 0`, [familyId])
    return result.rows.map((row) => row.id)
}

export async function deleteChild(id: string): Promise<void> {
    await execute(`DELETE FROM children WHERE id = ?`, [id])
}

// Clear stored schedules only while the family row is not on a paid plan that includes them.
// The subscription check is in the same UPDATE as the write, so a subscription update cannot commit between the decision and the delete.
export async function clearSchedulesIfUnentitled(familyId: string, plans: readonly string[], statuses: readonly string[], now: Date): Promise<number> {
    const hasSchedules = `json_array_length(json_extract(config, '$.schedules')) > 0`
    const clear = `UPDATE children SET config = json_set(config, '$.schedules', json('[]')), updated_at = ? WHERE family_id = ? AND ${hasSchedules}`
    if (!plans.length || !statuses.length) {
        return execute(clear, [iso(now), familyId])
    }
    const planList = [...plans]
    const statusList = [...statuses]
    return execute(`${clear} AND EXISTS (SELECT 1 FROM families WHERE id = ? AND (creem_subscription_status IS NULL OR creem_subscription_status NOT IN (${placeholders(statusList)}) OR plan NOT IN (${placeholders(planList)})))`, [
        iso(now),
        familyId,
        familyId,
        ...statusList,
        ...planList
    ])
}

export async function childNames(ids: string[]): Promise<NameRow[]> {
    if (!ids.length) {
        return []
    }
    const result = await query<NameRow>(`SELECT id, name FROM children WHERE id IN (${placeholders(ids)})`, ids)
    return result.rows
}

// ---- Devices ----

export async function insertDevice(device: Doc<DeviceDocument>): Promise<void> {
    const insert = deviceInsert(device)
    await execute(`INSERT INTO devices (${insert.columns}) VALUES (${placeholders(insert.params.map(() => "?"))})`, insert.params)
}

export async function getDevice(id: string): Promise<Doc<DeviceDocument> | null> {
    const row = await one<DeviceRow>(`SELECT * FROM devices WHERE id = ?`, [id])
    return row ? deviceFromRow(row) : null
}

export async function getDeviceInFamily(id: string, familyId: string): Promise<Doc<DeviceDocument> | null> {
    const row = await one<DeviceRow>(`SELECT * FROM devices WHERE id = ? AND family_id = ?`, [id, familyId])
    return row ? deviceFromRow(row) : null
}

export async function getActiveDeviceByTokenHash(tokenHash: string): Promise<Doc<DeviceDocument> | null> {
    const row = await one<DeviceRow>(`SELECT * FROM devices WHERE token_hash = ? AND status = 'active'`, [tokenHash])
    return row ? deviceFromRow(row) : null
}

export async function findPendingDeviceByPairingCode(pairingCodeHash: string, now: Date): Promise<Doc<DeviceDocument> | null> {
    const row = await one<DeviceRow>(`SELECT * FROM devices WHERE pairing_code_hash = ? AND status = 'pending' AND pairing_code_expires_at > ?`, [pairingCodeHash, iso(now)])
    return row ? deviceFromRow(row) : null
}

export async function listDevicesByChild(childId: string): Promise<Doc<DeviceDocument>[]> {
    const result = await query<DeviceRow>(`SELECT * FROM devices WHERE child_id = ? ORDER BY created_at ASC`, [childId])
    return result.rows.map(deviceFromRow)
}

export async function listActiveDevicesByChild(childId: string): Promise<Doc<DeviceDocument>[]> {
    const result = await query<DeviceRow>(`SELECT * FROM devices WHERE child_id = ? AND status = 'active'`, [childId])
    return result.rows.map(deviceFromRow)
}

export async function listDevicesByFamily(familyId: string): Promise<Doc<DeviceDocument>[]> {
    const result = await query<DeviceRow>(`SELECT * FROM devices WHERE family_id = ? ORDER BY created_at ASC`, [familyId])
    return result.rows.map(deviceFromRow)
}

export async function listActiveDevicesByFamily(familyId: string): Promise<Doc<DeviceDocument>[]> {
    const result = await query<DeviceRow>(`SELECT * FROM devices WHERE family_id = ? AND status = 'active'`, [familyId])
    return result.rows.map(deviceFromRow)
}

// Active devices of the given children, earliest created first.
export async function listActiveDeviceChildIds(familyId: string, childIds: string[]): Promise<{id: string; childId: string}[]> {
    if (!childIds.length) {
        return []
    }
    const result = await query<{id: string; child_id: string}>(`SELECT id, child_id FROM devices WHERE family_id = ? AND status = 'active' AND child_id IN (${placeholders(childIds)}) ORDER BY created_at ASC, id ASC`, [familyId, ...childIds])
    return result.rows.map((row) => ({id: row.id, childId: row.child_id}))
}

export async function listDeviceIds(familyId: string, childId: string): Promise<string[]> {
    const result = await query<IdRow>(`SELECT id FROM devices WHERE family_id = ? AND child_id = ? ORDER BY created_at ASC, id ASC`, [familyId, childId])
    return result.rows.map((row) => row.id)
}

export async function listDeviceIdsByChild(childId: string): Promise<string[]> {
    const result = await query<IdRow>(`SELECT id FROM devices WHERE child_id = ?`, [childId])
    return result.rows.map((row) => row.id)
}

export async function countDevices(familyId: string, childId: string): Promise<number> {
    return countOf(`SELECT COUNT(*) AS count FROM devices WHERE family_id = ? AND child_id = ?`, [familyId, childId])
}

export async function deviceNames(ids: string[]): Promise<NameRow[]> {
    if (!ids.length) {
        return []
    }
    const result = await query<NameRow>(`SELECT id, name FROM devices WHERE id IN (${placeholders(ids)})`, ids)
    return result.rows
}

export async function updateDevice(id: string, patch: DevicePatch, whereSql = "", whereParams: SqlValue[] = []): Promise<{changes: number; device: Doc<DeviceDocument> | null}> {
    const set = deviceSet(patch)
    if (!set.sql) {
        return {changes: 0, device: null}
    }
    const result = await query<DeviceRow>(`UPDATE devices SET ${set.sql} WHERE id = ? ${whereSql} RETURNING *`, [...set.params, id, ...whereParams])
    return {changes: result.changes, device: result.rows[0] ? deviceFromRow(result.rows[0]) : null}
}

export async function deleteDevice(id: string): Promise<void> {
    await execute(`DELETE FROM devices WHERE id = ?`, [id])
}

export async function deleteDevicesByChild(childId: string): Promise<void> {
    await execute(`DELETE FROM devices WHERE child_id = ?`, [childId])
}

// ---- Usage ----

export async function getUsageDay(childId: string, date: string): Promise<Doc<UsageDayDocument> | null> {
    const row = await one<UsageDayRow>(`SELECT * FROM usage_days WHERE child_id = ? AND date = ?`, [childId, date])
    return row ? usageDayFromRow(row) : null
}

export async function listUsageDays(childId: string, from: string, to: string): Promise<Doc<UsageDayDocument>[]> {
    const result = await query<UsageDayRow>(`SELECT * FROM usage_days WHERE child_id = ? AND date >= ? AND date <= ? ORDER BY date ASC`, [childId, from, to])
    return result.rows.map(usageDayFromRow)
}

export async function insertUsageDay(day: Doc<UsageDayDocument>): Promise<void> {
    await execute(`INSERT INTO usage_days (id, family_id, child_id, date, devices, extra_minutes, extra_time_request_ids, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [
        day._id,
        day.familyId,
        day.childId,
        day.date,
        jsonText(day.devices),
        day.extraMinutes,
        jsonText(day.extraTimeRequestIds ?? {}),
        iso(day.updatedAt)
    ])
}

export async function compareAndSetUsageDay(childId: string, date: string, expectedUpdatedAt: Date, devices: Record<string, number>, now: Date): Promise<Doc<UsageDayDocument> | null> {
    const row = await one<UsageDayRow>(`UPDATE usage_days SET devices = ?, updated_at = ? WHERE child_id = ? AND date = ? AND updated_at = ? RETURNING *`, [jsonText(devices), iso(now), childId, date, iso(expectedUpdatedAt)])
    return row ? usageDayFromRow(row) : null
}

export async function addExtraMinutes(familyId: string, childId: string, date: string, minutes: number, now: Date): Promise<Doc<UsageDayDocument>> {
    const row = await one<UsageDayRow>(
        `INSERT INTO usage_days (id, family_id, child_id, date, devices, extra_minutes, extra_time_request_ids, updated_at) VALUES (?, ?, ?, ?, '{}', ?, '{}', ?) ON CONFLICT(child_id, date) DO UPDATE SET extra_minutes = usage_days.extra_minutes + excluded.extra_minutes, updated_at = excluded.updated_at RETURNING *`,
        [createId(), familyId, childId, date, minutes, iso(now)]
    )
    if (!row) {
        throw new Error("Usage day upsert did not return a row")
    }
    return usageDayFromRow(row)
}

// Increment extra minutes only when this request id has not been granted yet. Returns whether this call granted it.
export async function grantRequestMinutes(familyId: string, childId: string, date: string, minutes: number, requestId: string, now: Date): Promise<boolean> {
    const path = jsonPath(requestId)
    const at = iso(now)
    const result = await query<{id: string}>(
        `INSERT INTO usage_days (id, family_id, child_id, date, devices, extra_minutes, extra_time_request_ids, updated_at) VALUES (?, ?, ?, ?, '{}', ?, json_object(?, json('true')), ?) ON CONFLICT(child_id, date) DO UPDATE SET extra_minutes = usage_days.extra_minutes + ?, extra_time_request_ids = json_set(usage_days.extra_time_request_ids, ?, json('true')), updated_at = ? WHERE json_type(usage_days.extra_time_request_ids, ?) IS NULL RETURNING id`,
        [createId(), familyId, childId, date, minutes, requestId, at, minutes, path, at, path]
    )
    return result.rows.length > 0
}

const appUsageUpsert = `INSERT INTO app_usage (id, family_id, child_id, device_id, date, app_id, used_seconds, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(child_id, device_id, date, app_id) DO UPDATE SET used_seconds = MAX(app_usage.used_seconds, excluded.used_seconds), updated_at = excluded.updated_at`

// Keep the maximum reported total for each app in one transaction, including a remote D1 batch.
export async function upsertAppUsage(familyId: string, childId: string, deviceId: string, date: string, apps: {appId: string; usedSeconds: number}[], now: Date): Promise<void> {
    if (apps.length === 0) {
        return
    }
    const at = iso(now)
    await batch(
        apps.map((app) => ({
            sql: appUsageUpsert,
            params: [createId(), familyId, childId, deviceId, date, app.appId, Math.max(0, Math.floor(app.usedSeconds)), at]
        }))
    )
}

export async function listAppUsage(childId: string, appIds: string[], from: string, to: string): Promise<{date: string; usedSeconds: number}[]> {
    if (!appIds.length) {
        return []
    }
    const result = await query<{date: string; used_seconds: number}>(`SELECT date, used_seconds FROM app_usage WHERE child_id = ? AND date >= ? AND date <= ? AND app_id IN (${placeholders(appIds)})`, [childId, from, to, ...appIds])
    return result.rows.map((row) => ({date: row.date, usedSeconds: Number(row.used_seconds)}))
}

export async function deleteUsageByChild(childId: string): Promise<void> {
    await execute(`DELETE FROM usage_days WHERE child_id = ?`, [childId])
    await execute(`DELETE FROM app_usage WHERE child_id = ?`, [childId])
}

// ---- Time bonuses ----

// Bonuses a child used in a date range and on one date.
export async function countBonusUses(childId: string, periodStart: string, periodEnd: string, date: string): Promise<{inPeriod: number; onDate: number}> {
    const row = await one<{in_period: number; on_date: number}>(`SELECT COUNT(*) AS in_period, COALESCE(SUM(CASE WHEN date = ? THEN 1 ELSE 0 END), 0) AS on_date FROM bonus_uses WHERE child_id = ? AND date >= ? AND date <= ?`, [
        date,
        childId,
        periodStart,
        periodEnd
    ])
    return {inPeriod: Number(row?.in_period ?? 0), onDate: Number(row?.on_date ?? 0)}
}

// Record a bonus only while the period and daily limits allow it. A single statement, so concurrent
// uses from two devices can never exceed the limits. Returns false when a limit was reached.
export async function insertBonusUseWithinLimits(
    use: {id: string; familyId: string; childId: string; deviceId: string; date: string; minutes: number; createdAt: Date},
    limits: {periodStart: string; periodEnd: string; perPeriod: number; perDay: number}
): Promise<boolean> {
    const changes = await execute(
        `INSERT INTO bonus_uses (id, family_id, child_id, device_id, date, minutes, created_at) SELECT ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM bonus_uses WHERE child_id = ? AND date >= ? AND date <= ?) < ? AND (SELECT COUNT(*) FROM bonus_uses WHERE child_id = ? AND date = ?) < ?`,
        [use.id, use.familyId, use.childId, use.deviceId, use.date, use.minutes, iso(use.createdAt), use.childId, limits.periodStart, limits.periodEnd, limits.perPeriod, use.childId, use.date, limits.perDay]
    )
    return changes > 0
}

export async function deleteBonusUse(id: string): Promise<void> {
    await execute(`DELETE FROM bonus_uses WHERE id = ?`, [id])
}

export async function deleteBonusUsesByChild(childId: string): Promise<void> {
    await execute(`DELETE FROM bonus_uses WHERE child_id = ?`, [childId])
}

// ---- Commands ----

export async function deletePendingCommands(deviceId: string, type: DeviceCommandType): Promise<void> {
    await execute(`DELETE FROM device_commands WHERE device_id = ? AND type = ? AND acked_at IS NULL`, [deviceId, type])
}

export async function insertCommand(command: Doc<DeviceCommandDocument>): Promise<void> {
    await execute(`INSERT INTO device_commands (id, family_id, device_id, type, payload, time_request_id, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [
        command._id,
        command.familyId,
        command.deviceId,
        command.type,
        jsonText(command.payload),
        command.timeRequestId ?? null,
        command.dedupeKey ?? null,
        iso(command.createdAt)
    ])
}

export async function listPendingCommands(deviceId: string, limit: number): Promise<Doc<DeviceCommandDocument>[]> {
    const result = await query<DeviceCommandRow>(`SELECT * FROM device_commands WHERE device_id = ? AND acked_at IS NULL ORDER BY created_at ASC LIMIT ?`, [deviceId, limit])
    return result.rows.map(commandFromRow)
}

export async function acknowledgeCommand(commandId: string, deviceId: string, result: string, error: string | null, now: Date): Promise<number> {
    return execute(`UPDATE device_commands SET acked_at = ?, result = ?, error = ? WHERE id = ? AND device_id = ?`, [iso(now), result, error, commandId, deviceId])
}

export async function deleteCommandsForDevice(deviceId: string): Promise<void> {
    await execute(`DELETE FROM device_commands WHERE device_id = ?`, [deviceId])
}

export async function deleteCommandsForChild(childId: string): Promise<void> {
    await execute(`DELETE FROM device_commands WHERE device_id IN (SELECT id FROM devices WHERE child_id = ?)`, [childId])
}

// ---- Time requests ----

export async function latestTimeRequest(childId: string, date: string): Promise<Doc<TimeRequestDocument> | null> {
    const row = await one<TimeRequestRow>(`SELECT * FROM time_requests WHERE child_id = ? AND date = ? ORDER BY created_at DESC LIMIT 1`, [childId, date])
    return row ? timeRequestFromRow(row) : null
}

export async function findPendingTimeRequest(childId: string, pendingDate: string): Promise<Doc<TimeRequestDocument> | null> {
    const row = await one<TimeRequestRow>(`SELECT * FROM time_requests WHERE child_id = ? AND pending_date = ?`, [childId, pendingDate])
    return row ? timeRequestFromRow(row) : null
}

export async function getTimeRequest(id: string): Promise<Doc<TimeRequestDocument> | null> {
    const row = await one<TimeRequestRow>(`SELECT * FROM time_requests WHERE id = ?`, [id])
    return row ? timeRequestFromRow(row) : null
}

export async function getTimeRequestInFamily(id: string, familyId: string): Promise<Doc<TimeRequestDocument> | null> {
    const row = await one<TimeRequestRow>(`SELECT * FROM time_requests WHERE id = ? AND family_id = ?`, [id, familyId])
    return row ? timeRequestFromRow(row) : null
}

export async function getTimeRequestByTokenHash(tokenHash: string): Promise<Doc<TimeRequestDocument> | null> {
    const row = await one<TimeRequestRow>(`SELECT * FROM time_requests WHERE token_hash = ?`, [tokenHash])
    return row ? timeRequestFromRow(row) : null
}

export async function insertTimeRequest(request: Doc<TimeRequestDocument>): Promise<void> {
    await execute(`INSERT INTO time_requests (id, family_id, child_id, device_id, date, minutes, status, pending_date, token_hash, created_at, expires_at, decided_at, decided_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        request._id,
        request.familyId,
        request.childId,
        request.deviceId,
        request.date,
        request.minutes,
        request.status,
        request.pendingDate ?? null,
        request.tokenHash,
        iso(request.createdAt),
        iso(request.expiresAt),
        request.decidedAt ? iso(request.decidedAt) : null,
        request.decidedByUserId ?? null
    ])
}

// Pending requests whose TTL passed, or whose family date is no longer today, including a date left in the future by a timezone change.
export async function expirePendingTimeRequests(scope: {familyId?: string; childId?: string; date?: string}, familyToday: string, now: Date): Promise<void> {
    await execute(
        `UPDATE time_requests SET status = 'expired', pending_date = NULL WHERE status = 'pending' AND (expires_at <= ? OR date != ?) AND family_id = COALESCE(?, family_id) AND child_id = COALESCE(?, child_id) AND date = COALESCE(?, date)`,
        [iso(now), familyToday, scope.familyId ?? null, scope.childId ?? null, scope.date ?? null]
    )
}

export async function expireTimeRequest(id: string, familyToday: string, now: Date): Promise<number> {
    return execute(`UPDATE time_requests SET status = 'expired', pending_date = NULL WHERE id = ? AND status = 'pending' AND (expires_at <= ? OR date != ?)`, [id, iso(now), familyToday])
}

export async function decideTimeRequestRow(id: string, status: TimeRequestStatus, decidedByUserId: string | null, familyToday: string, now: Date): Promise<Doc<TimeRequestDocument> | null> {
    const row = await one<TimeRequestRow>(`UPDATE time_requests SET status = ?, decided_at = ?, decided_by_user_id = ?, pending_date = NULL WHERE id = ? AND status = 'pending' AND expires_at > ? AND date = ? RETURNING *`, [
        status,
        iso(now),
        decidedByUserId,
        id,
        iso(now),
        familyToday
    ])
    return row ? timeRequestFromRow(row) : null
}

export async function listTimeRequests(filter: {familyId: string; childId?: string; status?: TimeRequestStatus}, limit: number): Promise<Doc<TimeRequestDocument>[]> {
    const clauses = ["family_id = ?"]
    const params: SqlValue[] = [filter.familyId]
    if (filter.childId) {
        clauses.push("child_id = ?")
        params.push(filter.childId)
    }
    if (filter.status) {
        clauses.push("status = ?")
        params.push(filter.status)
    }
    params.push(limit)
    const result = await query<TimeRequestRow>(`SELECT * FROM time_requests WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC LIMIT ?`, params)
    return result.rows.map(timeRequestFromRow)
}

export async function deleteTimeRequestsByChild(childId: string): Promise<void> {
    await execute(`DELETE FROM time_requests WHERE child_id = ?`, [childId])
}

// ---- Events, notifications, webhooks ----

const eventInsert = `INSERT INTO events (id, family_id, child_id, device_id, type, data, at, created_at, dedupe_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`

function eventParams(event: Doc<EventDocument>): SqlValue[] {
    return [event._id, event.familyId, event.childId, event.deviceId ?? null, event.type, jsonText(event.data), iso(event.at), iso(event.createdAt), event.dedupeKey ?? null]
}

export async function insertEvent(event: Doc<EventDocument>): Promise<void> {
    await execute(eventInsert, eventParams(event))
}

// Insert many events in one transaction. Callers can pass the full device batch instead of one round trip per row.
export async function insertEvents(events: Doc<EventDocument>[]): Promise<void> {
    await batch(events.map((event) => ({sql: eventInsert, params: eventParams(event)})))
}

export async function listEvents(filter: {childId: string; deviceId?: string; before?: Date}, limit: number): Promise<Doc<EventDocument>[]> {
    const clauses = ["child_id = ?"]
    const params: SqlValue[] = [filter.childId]
    if (filter.deviceId) {
        clauses.push("device_id = ?")
        params.push(filter.deviceId)
    }
    if (filter.before) {
        clauses.push("at < ?")
        params.push(iso(filter.before))
    }
    params.push(limit)
    const result = await query<EventRow>(`SELECT * FROM events WHERE ${clauses.join(" AND ")} ORDER BY at DESC LIMIT ?`, params)
    return result.rows.map(eventFromRow)
}

export async function deleteEventsByChild(childId: string): Promise<void> {
    await execute(`DELETE FROM events WHERE child_id = ?`, [childId])
}

export async function insertNotification(notification: Doc<NotificationDocument>): Promise<void> {
    await execute(`INSERT INTO notifications (id, family_id, type, title, message, child_id, device_id, created_at, i18n) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        notification._id,
        notification.familyId,
        notification.type,
        notification.title,
        notification.message,
        notification.childId ?? null,
        notification.deviceId ?? null,
        iso(notification.createdAt),
        notification.i18n ? jsonText(notification.i18n) : null
    ])
}

// Newest first, ordered by created_at and id so notifications sharing a timestamp page stably: `beforeId` is the id of the last item of the previous page.
export async function listNotifications(familyId: string, limit: number, before?: Date, beforeId?: string, unreadOnly = false): Promise<Doc<NotificationDocument>[]> {
    const clauses = ["family_id = ?"]
    const params: SqlValue[] = [familyId]
    if (before) {
        if (beforeId) {
            clauses.push("(created_at < ? OR (created_at = ? AND id < ?))")
            params.push(iso(before), iso(before), beforeId)
        } else {
            clauses.push("created_at < ?")
            params.push(iso(before))
        }
    }
    if (unreadOnly) {
        clauses.push("read_at IS NULL")
    }
    params.push(limit)
    const result = await query<NotificationRow>(`SELECT * FROM notifications WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC, id DESC LIMIT ?`, params)
    return result.rows.map(notificationFromRow)
}

// Mark the unread notifications of a family as read: all of them, or only the given ids.
export async function markNotificationsRead(familyId: string, now: Date, ids?: string[]): Promise<void> {
    if (ids && !ids.length) {
        return
    }
    const only = ids ? ` AND id IN (${ids.map(() => "?").join(", ")})` : ""
    await execute(`UPDATE notifications SET read_at = ? WHERE family_id = ? AND read_at IS NULL${only}`, [iso(now), familyId, ...(ids ?? [])])
}

export async function deleteNotificationsByChild(childId: string): Promise<void> {
    await execute(`DELETE FROM notifications WHERE child_id = ?`, [childId])
}

export async function insertWebhookEvent(eventId: string, processedAt: Date): Promise<void> {
    await execute(`INSERT INTO webhook_events (id, event_id, processed_at) VALUES (?, ?, ?)`, [createId(), eventId, iso(processedAt)])
}

// Forget a webhook event whose processing failed, so Creem's redelivery is processed again.
export async function deleteWebhookEvent(eventId: string): Promise<void> {
    await execute(`DELETE FROM webhook_events WHERE event_id = ?`, [eventId])
}
