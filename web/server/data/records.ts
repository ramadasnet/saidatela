// D1 queries for every stored document. Writes that must happen once use UNIQUE constraints or a conditional UPDATE.
import {defaultTimelineRetentionDays, type TimelineRetentionDays} from "~~/shared/types/domain"
import type {
    AiRecommendationAction,
    AiRecommendationDocument,
    ChildConfig,
    ChildDocument,
    DeviceCommandDocument,
    DeviceCommandType,
    DeviceDocument,
    EventDocument,
    EventType,
    FamilyDocument,
    FamilyInviteDocument,
    LoginTokenDocument,
    McpConnectionDocument,
    NotificationDocument,
    NotificationType,
    OAuthAuthorizationDocument,
    OAuthClientDocument,
    OAuthTransactionDocument,
    PlanId,
    SessionDocument,
    TimeRequestDocument,
    TimeRequestStatus,
    UsageDayDocument,
    UserDocument,
    UserPreferences
} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {createId, jsonPath} from "./ids"
import {
    aiRecommendationFromRow,
    childFromRow,
    commandFromRow,
    deviceFromRow,
    deviceInsert,
    deviceSet,
    eventFromRow,
    familyFromRow,
    inviteFromRow,
    iso,
    jsonParse,
    jsonText,
    loginTokenFromRow,
    mcpConnectionFromRow,
    notificationFromRow,
    oauthAuthorizationFromRow,
    oauthClientFromRow,
    oauthFromRow,
    timeRequestFromRow,
    usageDayFromRow,
    userFromRow,
    type AiRecommendationRow,
    type ChildRow,
    type DeviceCommandRow,
    type DevicePatch,
    type DeviceRow,
    type EventRow,
    type FamilyInviteRow,
    type FamilyRow,
    type LoginTokenRow,
    type McpConnectionRow,
    type NotificationRow,
    type OAuthAuthorizationRow,
    type OAuthClientRow,
    type OAuthTransactionRow,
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

function placeholders(values: readonly string[]): string {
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
        jsonText(user.preferences ?? {}),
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

export async function setUserFamily(id: string, familyId: string, now: Date): Promise<boolean> {
    const changed = await execute(
        `UPDATE users SET preferences = CASE WHEN family_id <> ? THEN json_remove(preferences, '$.supportAccessGrantedAt', '$.supportAccessExpiresAt') ELSE preferences END, family_id = ?, updated_at = ?
         WHERE id = ? AND EXISTS (SELECT 1 FROM families WHERE families.id = ?)`,
        [familyId, familyId, iso(now), id, familyId]
    )
    return changed === 1
}

export async function setLastLogin(id: string, at: Date): Promise<void> {
    await execute(`UPDATE users SET last_login_at = ? WHERE id = ?`, [iso(at), id])
}

// Merge preference changes without replacing settings written by another request.
export async function updateUserPreferences(id: string, preferences: UserPreferences, now: Date): Promise<void> {
    await execute(`UPDATE users SET preferences = json_patch(COALESCE(preferences, '{}'), ?), updated_at = ? WHERE id = ?`, [jsonText(preferences), iso(now), id])
}

// Change support consent only while the requesting parent still belongs to the family they saw.
export async function updateFamilySupportConsent(userId: string, familyId: string, expiresAt: Date | null, now: Date): Promise<boolean> {
    if (expiresAt) {
        const patch = {supportAccessGrantedAt: iso(now), supportAccessExpiresAt: iso(expiresAt)}
        return (await execute(`UPDATE users SET preferences = json_patch(preferences, ?), updated_at = ? WHERE id = ? AND family_id = ?`, [jsonText(patch), iso(now), userId, familyId])) === 1
    }
    return (
        (await execute(
            `UPDATE users SET preferences = json_remove(preferences, '$.supportAccessGrantedAt', '$.supportAccessExpiresAt'), updated_at = ?
            WHERE family_id = ? AND (id = ? OR json_type(preferences, '$.supportAccessGrantedAt') IS NOT NULL)
                AND EXISTS (SELECT 1 FROM users parent WHERE parent.id = ? AND parent.family_id = ?)`,
            [iso(now), familyId, userId, userId, familyId]
        )) > 0
    )
}

// ---- Families ----

export async function getFamily(id: string): Promise<Doc<FamilyDocument> | null> {
    const row = await one<FamilyRow>(`SELECT * FROM families WHERE id = ?`, [id])
    return row ? familyFromRow(row) : null
}

export async function findFamilyByStripeCustomer(customerId: string): Promise<Doc<FamilyDocument> | null> {
    const row = await one<FamilyRow>(`SELECT * FROM families WHERE stripe_customer_id = ?`, [customerId])
    return row ? familyFromRow(row) : null
}

// Store the family's first Stripe customer and return the one that is stored.
export async function claimStripeCustomer(familyId: string, customerId: string, now: Date): Promise<string> {
    await execute(`UPDATE families SET stripe_customer_id = ?, updated_at = ? WHERE id = ? AND stripe_customer_id IS NULL`, [customerId, iso(now), familyId])
    return (await getFamily(familyId))?.stripeCustomerId ?? customerId
}

export async function insertFamily(family: Doc<FamilyDocument>): Promise<void> {
    await execute(
        `INSERT INTO families (id, name, owner_user_id, timezone, plan, stripe_customer_id, stripe_subscription_id, stripe_subscription_status, stripe_product_id, plan_period_end, promo_ends_at, timeline_retention_days, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            family._id,
            family.name,
            family.ownerUserId,
            family.timezone,
            family.plan,
            family.stripeCustomerId ?? null,
            family.stripeSubscriptionId ?? null,
            family.stripeSubscriptionStatus ?? null,
            family.stripeProductId ?? null,
            family.planPeriodEnd ? iso(family.planPeriodEnd) : null,
            family.promoEndsAt ? iso(family.promoEndsAt) : null,
            family.timelineRetentionDays ?? defaultTimelineRetentionDays,
            iso(family.createdAt),
            iso(family.updatedAt)
        ]
    )
}

export interface FamilyPatch {
    name?: string
    timezone?: string
    plan?: PlanId
    timelineRetentionDays?: TimelineRetentionDays
    stripeCustomerId?: string | null
    stripeSubscriptionId?: string | null
    stripeSubscriptionStatus?: string | null
    stripeProductId?: string | null
    stripeSubscriptionReadAt?: string | null
    planPeriodEnd?: Date | null
    updatedAt?: Date
}

// `ifSubscription` makes the write conditional on the family still having that version of the Stripe
// subscription (nulls for none), so a writer working from an outdated copy cannot overwrite a newer one.
// Returns whether the family was updated.
export async function updateFamily(id: string, patch: FamilyPatch, ifSubscription?: {id: string | null; readAt: string | null}): Promise<boolean> {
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
    add("timeline_retention_days", patch.timelineRetentionDays)
    add("stripe_customer_id", patch.stripeCustomerId)
    add("stripe_subscription_id", patch.stripeSubscriptionId)
    add("stripe_subscription_status", patch.stripeSubscriptionStatus)
    add("stripe_product_id", patch.stripeProductId)
    add("stripe_subscription_read_at", patch.stripeSubscriptionReadAt)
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
    if (ifSubscription) {
        where += " AND stripe_subscription_id IS ? AND stripe_subscription_read_at IS ?"
        params.push(ifSubscription.id, ifSubscription.readAt)
    }
    return (await execute(`UPDATE families SET ${columns.join(", ")} WHERE ${where}`, params)) > 0
}

// Delete a family owned by the user along with all rows keyed by its family id (there are no FK cascades).
// The family delete only matches when its subscription has ended (`endedStatuses`) or never existed, so a family that
// gained a chargeable subscription meanwhile is kept with its rows. The NOT EXISTS guard keeps the family-scoped rows
// whenever the family survives. Locally one transaction, remotely ordered statements.
export async function deleteOwnedFamily(id: string, ownerUserId: string, endedStatuses: readonly string[]): Promise<void> {
    const familyTables = ["family_invites", "children", "devices", "usage_days", "app_usage", "device_commands", "time_requests", "bonus_uses", "events", "notifications", "ai_recommendations"]
    const subscriptionGuard = endedStatuses.length ? `(stripe_subscription_id IS NULL OR stripe_subscription_status IN (${placeholders(endedStatuses)}))` : `stripe_subscription_id IS NULL`
    await batch([
        {sql: `DELETE FROM families WHERE id = ? AND owner_user_id = ? AND ${subscriptionGuard}`, params: [id, ownerUserId, ...endedStatuses]},
        ...familyTables.map((table) => ({sql: `DELETE FROM ${table} WHERE family_id = ? AND NOT EXISTS (SELECT 1 FROM families WHERE id = ?)`, params: [id, id]}))
    ])
}

// Families whose stored free promo has ended and that the promoExpiry job has not processed yet.
export async function listFamiliesPendingPromoExpiry(now: Date): Promise<Doc<FamilyDocument>[]> {
    const result = await query<FamilyRow>(`SELECT * FROM families WHERE promo_ends_at IS NOT NULL AND promo_ends_at <= ? AND (promo_expired_at IS NULL OR promo_expired_at != promo_ends_at)`, [iso(now)])
    return result.rows.map(familyFromRow)
}

// Read the family only if the job still owns the claim for the current promo date.
export async function getClaimedPromoFamily(id: string, endsAt: Date, claimedAt: Date): Promise<Doc<FamilyDocument> | null> {
    const row = await one<FamilyRow>(`SELECT * FROM families WHERE id = ? AND promo_ends_at = ? AND promo_expiry_claimed_at = ?`, [id, iso(endsAt), iso(claimedAt)])
    return row ? familyFromRow(row) : null
}

// A crashed claim stays taken for this long. It is shorter than the hourly cron, so the next run can retry it.
export const promoExpiryClaimLeaseMs = 15 * 60 * 1000

// Take a retryable claim. This does not finish the family: completion is recorded only after the work succeeds.
// Returns false when another run holds a fresh claim or the family is already finished.
export async function claimPromoExpiry(id: string, endsAt: Date, now: Date): Promise<boolean> {
    const staleBefore = new Date(now.getTime() - promoExpiryClaimLeaseMs)
    const changes = await execute(
        `UPDATE families SET promo_expiry_claimed_at = ?, updated_at = ? WHERE id = ? AND promo_ends_at = ? AND promo_ends_at <= ? AND (promo_expired_at IS NULL OR promo_expired_at != promo_ends_at) AND (promo_expiry_claimed_at IS NULL OR promo_expiry_claimed_at <= ?)`,
        [iso(now), iso(now), id, iso(endsAt), iso(now), iso(staleBefore)]
    )
    return changes === 1
}

// Record that the promo end was processed, and only while this run still holds the claim.
export async function completePromoExpiry(id: string, endsAt: Date, claimedAt: Date, now: Date): Promise<boolean> {
    const changes = await execute(
        `UPDATE families SET promo_expired_at = ?, promo_expiry_claimed_at = NULL, updated_at = ? WHERE id = ? AND promo_ends_at = ? AND promo_expiry_claimed_at = ? AND (promo_expired_at IS NULL OR promo_expired_at != promo_ends_at)`,
        [iso(endsAt), iso(now), id, iso(endsAt), iso(claimedAt)]
    )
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
    await execute(`INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`, [session._id, session.userId, session.tokenHash, iso(session.createdAt), iso(session.expiresAt)])
}

export async function deleteSession(id: string): Promise<void> {
    await execute(`DELETE FROM sessions WHERE id = ?`, [id])
}

/** Sign the user out everywhere, including the browsers that receive their guardian push alerts. */
export async function deleteSessionsForUser(userId: string): Promise<void> {
    await execute(`DELETE FROM sessions WHERE user_id = ?`, [userId])
    await execute(`DELETE FROM push_subscriptions WHERE user_id = ?`, [userId])
}

// Preserve the distinction between an invalid token, a deleted user, and a missing family.
export async function getSessionAccount(tokenHash: string, now: Date) {
    const row = await one<
        Omit<FamilyRow & UserRow, "id"> & {
            id: string | null
            user_id: string | null
            user_created_at: string
            user_updated_at: string
            session_id: string
            credential_id: string | null
            unlock_hash: string | null
            unlock_expires_at: string | null
        }
    >(
        `SELECT f.*, u.id AS user_id, u.email, u.display_name, u.avatar_url, u.family_id,
                u.providers, u.preferences, u.created_at AS user_created_at, u.updated_at AS user_updated_at, u.last_login_at,
                s.id AS session_id, a.credential_id, a.unlock_hash, a.unlock_expires_at
         FROM sessions s LEFT JOIN users u ON u.id = s.user_id LEFT JOIN families f ON f.id = u.family_id
         LEFT JOIN app_lock_credentials a ON a.session_id = s.id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
        [tokenHash, iso(now)]
    )
    return row
        ? {
              id: row.session_id,
              appLock: row.credential_id ? {hash: row.unlock_hash, expiresAt: row.unlock_expires_at} : null,
              user: row.user_id ? userFromRow({...row, id: row.user_id, created_at: row.user_created_at, updated_at: row.user_updated_at}) : null,
              family: row.id ? familyFromRow({...row, id: row.id}) : null
          }
        : null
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

// ---- MCP OAuth clients, authorizations and connections ----

export async function insertOAuthClient(client: Doc<OAuthClientDocument>): Promise<void> {
    await execute(`INSERT INTO oauth_clients (id, kind, client_name, client_uri, redirect_uris, token_endpoint_auth_method, client_secret_hash, created_at, metadata_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        client._id,
        client.kind,
        client.clientName,
        client.clientUri ?? null,
        jsonText(client.redirectUris),
        client.tokenEndpointAuthMethod,
        client.clientSecretHash ?? null,
        iso(client.createdAt),
        client.metadataExpiresAt ? iso(client.metadataExpiresAt) : null
    ])
}

// Replace a cached Client ID Metadata Document (kind "cimd") after a fresh fetch.
export async function upsertOAuthClient(client: Doc<OAuthClientDocument>): Promise<void> {
    await execute(
        `INSERT INTO oauth_clients (id, kind, client_name, client_uri, redirect_uris, token_endpoint_auth_method, client_secret_hash, created_at, metadata_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET kind = excluded.kind, client_name = excluded.client_name, client_uri = excluded.client_uri, redirect_uris = excluded.redirect_uris, token_endpoint_auth_method = excluded.token_endpoint_auth_method, client_secret_hash = excluded.client_secret_hash, metadata_expires_at = excluded.metadata_expires_at`,
        [
            client._id,
            client.kind,
            client.clientName,
            client.clientUri ?? null,
            jsonText(client.redirectUris),
            client.tokenEndpointAuthMethod,
            client.clientSecretHash ?? null,
            iso(client.createdAt),
            client.metadataExpiresAt ? iso(client.metadataExpiresAt) : null
        ]
    )
}

export async function getOAuthClient(clientId: string): Promise<Doc<OAuthClientDocument> | null> {
    const row = await one<OAuthClientRow>(`SELECT * FROM oauth_clients WHERE id = ?`, [clientId])
    return row ? oauthClientFromRow(row) : null
}

export async function insertOAuthAuthorization(authorization: Doc<OAuthAuthorizationDocument>): Promise<void> {
    await execute(`INSERT INTO oauth_authorizations (id, request_hash, client_id, redirect_uri, state, code_challenge, scope, resource, user_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        authorization._id,
        authorization.requestHash ?? null,
        authorization.clientId,
        authorization.redirectUri,
        authorization.state ?? null,
        authorization.codeChallenge,
        authorization.scope ?? null,
        authorization.resource ?? null,
        authorization.userId ?? null,
        authorization.codeHash ?? null,
        iso(authorization.createdAt),
        iso(authorization.expiresAt)
    ])
}

// A consent request that can still be decided: found by its request token, fresh and not approved yet.
export async function getPendingOAuthAuthorization(requestHash: string, now: Date): Promise<Doc<OAuthAuthorizationDocument> | null> {
    const row = await one<OAuthAuthorizationRow>(`SELECT * FROM oauth_authorizations WHERE request_hash = ? AND expires_at > ? AND code_hash IS NULL`, [requestHash, iso(now)])
    return row ? oauthAuthorizationFromRow(row) : null
}

// Single-use approval: only a still-pending request can be turned into an authorization code.
export async function approveOAuthAuthorization(requestHash: string, userId: string, codeHash: string, expiresAt: Date, now: Date): Promise<boolean> {
    const changes = await execute(`UPDATE oauth_authorizations SET user_id = ?, code_hash = ?, expires_at = ?, request_hash = NULL WHERE request_hash = ? AND code_hash IS NULL AND expires_at > ?`, [
        userId,
        codeHash,
        iso(expiresAt),
        requestHash,
        iso(now)
    ])
    return changes === 1
}

// Atomically exchange a live authorization code for its authorization row.
export async function consumeOAuthAuthorizationCode(codeHash: string, now: Date): Promise<Doc<OAuthAuthorizationDocument> | null> {
    const row = await one<OAuthAuthorizationRow>(`DELETE FROM oauth_authorizations WHERE code_hash = ? AND expires_at > ? RETURNING *`, [codeHash, iso(now)])
    return row ? oauthAuthorizationFromRow(row) : null
}

export async function deleteOAuthAuthorization(id: string): Promise<void> {
    await execute(`DELETE FROM oauth_authorizations WHERE id = ?`, [id])
}

// One connection per user and client: a new approval atomically replaces the previous one.
export async function insertMcpConnection(connection: Doc<McpConnectionDocument>): Promise<void> {
    await execute(
        `INSERT OR REPLACE INTO mcp_connections (id, user_id, client_id, client_name, scope, resource, access_token_hash, access_expires_at, refresh_token_hash, previous_refresh_token_hash, refresh_expires_at, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            connection._id,
            connection.userId,
            connection.clientId,
            connection.clientName,
            connection.scope ?? null,
            connection.resource ?? null,
            connection.accessTokenHash,
            iso(connection.accessExpiresAt),
            connection.refreshTokenHash,
            connection.previousRefreshTokenHash ?? null,
            iso(connection.refreshExpiresAt),
            iso(connection.createdAt),
            connection.lastUsedAt ? iso(connection.lastUsedAt) : null
        ]
    )
}

export async function getMcpConnectionByAccessHash(accessTokenHash: string, now: Date): Promise<Doc<McpConnectionDocument> | null> {
    const row = await one<McpConnectionRow>(`SELECT * FROM mcp_connections WHERE access_token_hash = ? AND access_expires_at > ?`, [accessTokenHash, iso(now)])
    return row ? mcpConnectionFromRow(row) : null
}

export async function getMcpConnectionByRefreshHash(refreshTokenHash: string, now: Date): Promise<Doc<McpConnectionDocument> | null> {
    const row = await one<McpConnectionRow>(`SELECT * FROM mcp_connections WHERE (refresh_token_hash = ? OR previous_refresh_token_hash = ?) AND refresh_expires_at > ?`, [refreshTokenHash, refreshTokenHash, iso(now)])
    return row ? mcpConnectionFromRow(row) : null
}

// Rotate the tokens of a connection. `presented` is which stored hash the client sent: the current
// one moves to previous, and the previous one is cleared once retried so it works only once.
// The update only lands while the presented hash is still stored, so a concurrent rotation with a
// stale token cannot clobber the row; a losing call sees 0 changes.
export async function rotateMcpConnection(id: string, presented: "current" | "previous", presentedHash: string, newAccessTokenHash: string, accessExpiresAt: Date, newRefreshTokenHash: string, refreshExpiresAt: Date): Promise<boolean> {
    const changes =
        presented === "current"
            ? await execute(`UPDATE mcp_connections SET previous_refresh_token_hash = refresh_token_hash, refresh_token_hash = ?, access_token_hash = ?, access_expires_at = ?, refresh_expires_at = ? WHERE id = ? AND refresh_token_hash = ?`, [
                  newRefreshTokenHash,
                  newAccessTokenHash,
                  iso(accessExpiresAt),
                  iso(refreshExpiresAt),
                  id,
                  presentedHash
              ])
            : await execute(`UPDATE mcp_connections SET previous_refresh_token_hash = NULL, refresh_token_hash = ?, access_token_hash = ?, access_expires_at = ?, refresh_expires_at = ? WHERE id = ? AND previous_refresh_token_hash = ?`, [
                  newRefreshTokenHash,
                  newAccessTokenHash,
                  iso(accessExpiresAt),
                  iso(refreshExpiresAt),
                  id,
                  presentedHash
              ])
    return changes === 1
}

// Refresh the last-used marker, at most once per `staleBefore` window to avoid a write per call.
export async function touchMcpConnection(id: string, at: Date, staleBefore: Date): Promise<void> {
    await execute(`UPDATE mcp_connections SET last_used_at = ? WHERE id = ? AND (last_used_at IS NULL OR last_used_at <= ?)`, [iso(at), id, iso(staleBefore)])
}

// Connections of one user still refreshable, newest first, with the client's redirect URIs joined in.
export async function listMcpConnections(userId: string, now: Date): Promise<(Doc<McpConnectionDocument> & {redirectUris: string[]})[]> {
    const result = await query<McpConnectionRow & {redirect_uris: string | null}>(
        `SELECT m.*, c.redirect_uris FROM mcp_connections m LEFT JOIN oauth_clients c ON c.id = m.client_id WHERE m.user_id = ? AND m.refresh_expires_at > ? ORDER BY m.created_at DESC`,
        [userId, iso(now)]
    )
    return result.rows.map((row) => ({...mcpConnectionFromRow(row), redirectUris: jsonParse<string[]>(row.redirect_uris ?? "[]", [])}))
}

export async function deleteMcpConnection(id: string, userId: string): Promise<number> {
    return execute(`DELETE FROM mcp_connections WHERE id = ? AND user_id = ?`, [id, userId])
}

// Also drops approved but not yet exchanged authorization codes, so an approval given for a previous
// family cannot be exchanged after the user changes family. Codes go first so an exchange that races
// with this call still ends up with a connection that is deleted below.
export async function deleteMcpConnectionsForUser(userId: string): Promise<void> {
    await execute(`DELETE FROM oauth_authorizations WHERE user_id = ?`, [userId])
    await execute(`DELETE FROM mcp_connections WHERE user_id = ?`, [userId])
}

// RFC 7009 revocation: the client's token may be the access, the current or the previous refresh token.
export async function deleteMcpConnectionByTokenHash(clientId: string, tokenHash: string): Promise<number> {
    return execute(`DELETE FROM mcp_connections WHERE client_id = ? AND (access_token_hash = ? OR refresh_token_hash = ? OR previous_refresh_token_hash = ?)`, [clientId, tokenHash, tokenHash, tokenHash])
}

// Drop every connection of a family whose plan no longer includes MCP.
export async function deleteMcpConnectionsForFamily(familyId: string): Promise<number> {
    return execute(`DELETE FROM mcp_connections WHERE user_id IN (SELECT id FROM users WHERE family_id = ?)`, [familyId])
}

// ---- Children ----

export async function insertChild(child: Doc<ChildDocument>): Promise<void> {
    await execute(`INSERT INTO children (id, family_id, name, age, birth_year, birth_month, color, config, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        child._id,
        child.familyId,
        child.name,
        child.age ?? null,
        child.birthYear ?? null,
        child.birthMonth ?? null,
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
    const result = await query<ChildRow>(`SELECT * FROM children WHERE family_id = ? ORDER BY created_at ASC, id ASC`, [familyId])
    return result.rows.map(childFromRow)
}

export async function listChildIds(familyId: string): Promise<string[]> {
    const result = await query<IdRow>(`SELECT id FROM children WHERE family_id = ? ORDER BY created_at ASC, id ASC`, [familyId])
    return result.rows.map((row) => row.id)
}

export async function countChildren(familyId: string): Promise<number> {
    return countOf(`SELECT COUNT(*) AS count FROM children WHERE family_id = ?`, [familyId])
}

export async function updateChild(id: string, patch: {name?: string; age?: number | null; birthYear?: number | null; birthMonth?: number | null; color?: string; config?: ChildConfig; updatedAt: Date}): Promise<void> {
    const columns = ["updated_at = ?"]
    const params: SqlValue[] = [iso(patch.updatedAt)]
    if (patch.name) {
        columns.push("name = ?")
        params.push(patch.name)
    }
    if (patch.age !== undefined) {
        columns.push("age = ?")
        params.push(patch.age)
    }
    if (patch.birthYear !== undefined) {
        columns.push("birth_year = ?")
        params.push(patch.birthYear)
    }
    if (patch.birthMonth !== undefined) {
        columns.push("birth_month = ?")
        params.push(patch.birthMonth)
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
export async function clearSchedulesIfUnentitled(familyId: string, plans: readonly string[], statuses: readonly string[], now: Date, promoGrantsSchedules: boolean, claim?: {endsAt: Date; claimedAt: Date}): Promise<number> {
    const hasSchedules = `json_array_length(json_extract(config, '$.schedules')) > 0`
    const checks = ["id = ?"]
    const params = [iso(now), familyId, familyId]
    if (plans.length && statuses.length) {
        checks.push(`(stripe_subscription_status IS NULL OR stripe_subscription_status NOT IN (${placeholders(statuses)}) OR plan NOT IN (${placeholders(plans)}))`)
        params.push(...statuses, ...plans)
    }
    if (promoGrantsSchedules || claim) {
        checks.push("(promo_ends_at IS NULL OR promo_ends_at <= ?)")
        params.push(iso(now))
    }
    if (claim) {
        checks.push("promo_ends_at = ? AND promo_expiry_claimed_at = ?")
        params.push(iso(claim.endsAt), iso(claim.claimedAt))
    }
    return execute(
        `UPDATE children SET config = json_set(config, '$.schedules', json('[]')), updated_at = ? WHERE family_id = ? AND ${hasSchedules}
            AND EXISTS (SELECT 1 FROM families WHERE ${checks.join(" AND ")})`,
        params
    )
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
    const result = await query<DeviceRow>(`SELECT * FROM devices WHERE family_id = ? ORDER BY created_at ASC, id ASC`, [familyId])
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

export async function listFamilyUsageForDay(familyId: string, date: string): Promise<Doc<UsageDayDocument>[]> {
    const result = await query<UsageDayRow>(`SELECT u.* FROM children c JOIN usage_days u ON u.child_id = c.id AND u.family_id = c.family_id WHERE c.family_id = ? AND u.date = ?`, [familyId, date])
    return result.rows.map(usageDayFromRow)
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

// Clear a day's extra allowance without touching usage or request deduplication.
export async function clearExtraMinutes(familyId: string, childId: string, date: string, now: Date): Promise<boolean> {
    const changes = await execute("UPDATE usage_days SET extra_minutes = 0, updated_at = ? WHERE family_id = ? AND child_id = ? AND date = ? AND extra_minutes > 0", [iso(now), familyId, childId, date])
    return changes > 0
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

// Top used apps for a child over a date range, aggregated across all devices.
export async function listTopAppUsage(childId: string, from: string, to: string, limit = -1): Promise<{appId: string; usedSeconds: number}[]> {
    const result = await query<{app_id: string; used_seconds: number}>(
        `SELECT app_id, SUM(used_seconds) AS used_seconds FROM app_usage WHERE child_id = ? AND date >= ? AND date <= ? GROUP BY app_id HAVING SUM(used_seconds) > 0 ORDER BY used_seconds DESC LIMIT ?`,
        [childId, from, to, limit]
    )
    return result.rows.map((row) => ({appId: row.app_id, usedSeconds: Number(row.used_seconds)}))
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

// Stop delivery without losing the dedupe keys used by approved request retries.
export async function cancelPendingCommands(deviceId: string, type: DeviceCommandType, now: Date): Promise<void> {
    await execute(`UPDATE device_commands SET acked_at = ?, result = 'cancelled' WHERE device_id = ? AND type = ? AND acked_at IS NULL`, [iso(now), deviceId, type])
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

// Batch inserts skip rows whose dedupe key is already stored, so a retried device batch never writes an event twice.
// Rows without a key never conflict, because SQLite treats every NULL as distinct.
const eventInsertOnce = `${eventInsert} ON CONFLICT(dedupe_key) DO NOTHING`

// Insert many events in one transaction. Callers can pass the full device batch instead of one round trip per row.
export async function insertEvents(events: Doc<EventDocument>[]): Promise<void> {
    await batch(events.map((event) => ({sql: eventInsertOnce, params: eventParams(event)})))
}

// Events of a child, newest first. `search` matches the event type, any value of its data or the device name.
export async function listEvents(filter: {familyId: string; childId: string; deviceId?: string; before?: Date; beforeId?: string; after?: Date; search?: string}, limit: number): Promise<Doc<EventDocument>[]> {
    const clauses = ["family_id = ?", "child_id = ?"]
    const params: SqlValue[] = [filter.familyId, filter.childId]
    if (filter.deviceId) {
        clauses.push("device_id = ?")
        params.push(filter.deviceId)
    }
    if (filter.before) {
        if (filter.beforeId) {
            // The redundant `at <= ?` lets SQLite range-scan the (family_id, child_id, at) index instead of testing every row.
            clauses.push("at <= ?", "(at < ? OR (at = ? AND id < ?))")
            params.push(iso(filter.before), iso(filter.before), iso(filter.before), filter.beforeId)
        } else {
            clauses.push("at < ?")
            params.push(iso(filter.before))
        }
    }
    if (filter.after) {
        clauses.push("at > ?")
        params.push(iso(filter.after))
    }
    if (filter.search) {
        const pattern = `%${filter.search.replace(/[\\%_]/g, "\\$&")}%`
        clauses.push(
            "(type LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM json_each(events.data) WHERE CAST(json_each.value AS TEXT) LIKE ? ESCAPE '\\') OR device_id IN (SELECT id FROM devices WHERE child_id = events.child_id AND name LIKE ? ESCAPE '\\'))"
        )
        params.push(pattern, pattern, pattern)
    }
    params.push(limit)
    const result = await query<EventRow>(`SELECT * FROM events WHERE ${clauses.join(" AND ")} ORDER BY at DESC, id DESC LIMIT ?`, params)
    return result.rows.map(eventFromRow)
}

// Recent events of selected types for one child since a cutoff timestamp, newest first.
export async function listEventsSince(childId: string, since: Date, types: readonly EventType[], limit: number): Promise<Doc<EventDocument>[]> {
    if (!types.length) {
        return []
    }
    const typeList = [...types]
    const result = await query<EventRow>(`SELECT * FROM events WHERE child_id = ? AND at >= ? AND type IN (${placeholders(typeList)}) ORDER BY at DESC LIMIT ?`, [childId, iso(since), ...typeList, limit])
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
export async function listNotifications(familyId: string, limit: number, before?: Date, beforeId?: string, unreadOnly = false, types?: readonly NotificationType[]): Promise<Doc<NotificationDocument>[]> {
    if (types?.length === 0) {
        return []
    }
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
    if (types) {
        clauses.push(`type IN (${types.map(() => "?").join(", ")})`)
        params.push(...types)
    }
    params.push(limit)
    const result = await query<NotificationRow>(`SELECT * FROM notifications WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC, id DESC LIMIT ?`, params)
    return result.rows.map(notificationFromRow)
}

// Mark unread family notifications as read, optionally restricted by id and type.
export async function markNotificationsRead(familyId: string, now: Date, ids?: string[], types?: readonly NotificationType[]): Promise<void> {
    if (ids?.length === 0 || types?.length === 0) {
        return
    }
    const byId = ids ? ` AND id IN (${ids.map(() => "?").join(", ")})` : ""
    const byType = types ? ` AND type IN (${types.map(() => "?").join(", ")})` : ""
    await execute(`UPDATE notifications SET read_at = ? WHERE family_id = ? AND read_at IS NULL${byId}${byType}`, [iso(now), familyId, ...(ids ?? []), ...(types ?? [])])
}

export async function deleteNotificationsByChild(childId: string): Promise<void> {
    await execute(`DELETE FROM notifications WHERE child_id = ?`, [childId])
}

export async function insertWebhookEvent(eventId: string, processedAt: Date): Promise<void> {
    await execute(`INSERT INTO webhook_events (id, event_id, processed_at) VALUES (?, ?, ?)`, [createId(), eventId, iso(processedAt)])
}

export async function hasWebhookEvent(eventId: string): Promise<boolean> {
    return Boolean(await one<IdRow>(`SELECT id FROM webhook_events WHERE event_id = ?`, [eventId]))
}

// ---- AI recommendations ----

export async function getAiRecommendation(childId: string): Promise<Doc<AiRecommendationDocument> | null> {
    const row = await one<AiRecommendationRow>(`SELECT * FROM ai_recommendations WHERE child_id = ?`, [childId])
    return row ? aiRecommendationFromRow(row) : null
}

export async function listAiRecommendations(familyId: string): Promise<Doc<AiRecommendationDocument>[]> {
    const result = await query<AiRecommendationRow>(`SELECT * FROM ai_recommendations WHERE family_id = ?`, [familyId])
    return result.rows.map(aiRecommendationFromRow)
}

// Families that turned the weekly AI advice on.
export async function listAiAdviceFamilyIds(): Promise<string[]> {
    const result = await query<IdRow>(`SELECT id FROM families WHERE ai_advice_enabled = 1`)
    return result.rows.map((row) => row.id)
}

// Turn the weekly AI advice on or off. Either way the stored advice is dropped and the inactivity period restarts.
export async function setAiAdvice(familyId: string, enabled: boolean, now: Date): Promise<void> {
    // Remote writes are not atomic: deleting first keeps a failure retryable, deleting last covers advice stored in between.
    const purge = {sql: `DELETE FROM ai_recommendations WHERE family_id = ?`, params: [familyId]}
    await batch([purge, {sql: `UPDATE families SET ai_advice_enabled = ?, ai_advice_pending_since = NULL, updated_at = ? WHERE id = ?`, params: [enabled ? 1 : 0, iso(now), familyId]}, purge])
}

// Start the inactivity period at the first advice with suggested changes, unless it is already running.
export async function markAiAdvicePending(familyId: string, since: Date): Promise<void> {
    await execute(`UPDATE families SET ai_advice_pending_since = ? WHERE id = ? AND ai_advice_enabled = 1 AND ai_advice_pending_since IS NULL`, [iso(since), familyId])
}

// A parent acted on the advice: end the inactivity period.
export async function clearAiAdvicePending(familyId: string): Promise<void> {
    await execute(`UPDATE families SET ai_advice_pending_since = NULL WHERE id = ?`, [familyId])
}

// Store or replace the latest AI recommendation for a child. Nothing is stored if the family turned the advice off meanwhile.
export async function upsertAiRecommendation(recommendation: Doc<AiRecommendationDocument>): Promise<void> {
    await execute(
        `INSERT INTO ai_recommendations (id, family_id, child_id, child_age, locale, provider, model, lookback_days, summary, insights, actions, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM families WHERE id = ? AND ai_advice_enabled = 1)
         ON CONFLICT (child_id) DO UPDATE SET id = excluded.id, child_age = excluded.child_age, locale = excluded.locale, provider = excluded.provider, model = excluded.model, lookback_days = excluded.lookback_days, summary = excluded.summary, insights = excluded.insights, actions = excluded.actions, created_at = excluded.created_at`,
        [
            recommendation._id,
            recommendation.familyId,
            recommendation.childId,
            recommendation.childAge,
            recommendation.locale,
            recommendation.provider,
            recommendation.model,
            recommendation.lookbackDays,
            recommendation.summary,
            jsonText(recommendation.insights),
            jsonText(recommendation.actions),
            iso(recommendation.createdAt),
            recommendation.familyId
        ]
    )
}

// Update the stored actions JSON (for example after marking an action as applied).
export async function updateAiRecommendationActions(id: string, actions: AiRecommendationAction[]): Promise<void> {
    await execute(`UPDATE ai_recommendations SET actions = ? WHERE id = ?`, [jsonText(actions), id])
}

export async function deleteAiRecommendationByChild(childId: string): Promise<void> {
    await execute(`DELETE FROM ai_recommendations WHERE child_id = ?`, [childId])
}
