// Map D1 rows to domain documents and back. Dates are ISO-8601 text; nested objects are JSON columns.
import type {Locale} from "~~/shared/i18n"
import {defaultTimelineRetentionDays, timelineRetentionOptions, type TimelineRetentionDays} from "~~/shared/types/domain"
import type {
    AiRecommendationAction,
    AiRecommendationDocument,
    AppUsageDocument,
    AuthProvider,
    ChildConfig,
    ChildDocument,
    DeviceCommandDocument,
    DeviceCommandType,
    DeviceDocument,
    DeviceHeartbeatInfo,
    EventDocument,
    EventType,
    FamilyDocument,
    FamilyInviteDocument,
    GeoLocation,
    InstalledApp,
    LoginTokenDocument,
    McpConnectionDocument,
    NotificationDocument,
    NotificationI18n,
    NotificationType,
    OAuthAuthorizationDocument,
    OAuthClientDocument,
    OAuthTransactionDocument,
    PlanId,
    Platform,
    ProtectionState,
    TimeRequestDocument,
    TimeRequestStatus,
    UsageDayDocument,
    UserDocument,
    UserPreferences,
    WebhookEventDocument
} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"

export function iso(value: Date): string {
    return value.toISOString()
}

function dateOrUndefined(value: string | null): Date | undefined {
    return value ? new Date(value) : undefined
}

export function jsonParse<T>(value: string, fallback: T): T {
    try {
        return JSON.parse(value) as T
    } catch {
        return fallback
    }
}

export function jsonText(value: unknown): string {
    return JSON.stringify(value, (_key, item) => (item instanceof Date ? item.toISOString() : item))
}

function protectionToJson(protection: ProtectionState): string {
    return JSON.stringify({
        active: protection.active,
        disabledAt: protection.disabledAt ? protection.disabledAt.toISOString() : null,
        disabledBy: protection.disabledBy,
        reactivateAt: protection.reactivateAt ? protection.reactivateAt.toISOString() : null
    })
}

function protectionFromJson(value: string): ProtectionState {
    const parsed = jsonParse(value, {active: true, disabledAt: null, disabledBy: null, reactivateAt: null}) as {active: boolean; disabledAt: string | null; disabledBy: ProtectionState["disabledBy"]; reactivateAt: string | null}
    return {
        active: Boolean(parsed.active),
        disabledAt: parsed.disabledAt ? new Date(parsed.disabledAt) : null,
        disabledBy: parsed.disabledBy ?? null,
        reactivateAt: parsed.reactivateAt ? new Date(parsed.reactivateAt) : null
    }
}

function heartbeatToJson(heartbeat: DeviceHeartbeatInfo): string {
    return JSON.stringify({...heartbeat, at: heartbeat.at.toISOString()})
}

function heartbeatFromJson(value: string): DeviceHeartbeatInfo {
    const parsed = JSON.parse(value) as Omit<DeviceHeartbeatInfo, "at"> & {at: string}
    return {...parsed, at: new Date(parsed.at)}
}

function locationToJson(location: GeoLocation): string {
    return JSON.stringify({...location, at: location.at.toISOString()})
}

function locationFromJson(value: string): GeoLocation {
    const parsed = JSON.parse(value) as Omit<GeoLocation, "at"> & {at: string}
    return {...parsed, at: new Date(parsed.at)}
}

export interface UserRow {
    id: string
    email: string
    display_name: string | null
    avatar_url: string | null
    family_id: string
    providers: string
    preferences: string
    created_at: string
    updated_at: string
    last_login_at: string | null
}

export function userFromRow(row: UserRow): Doc<UserDocument> {
    const user: Doc<UserDocument> = {
        _id: row.id,
        email: row.email,
        familyId: row.family_id,
        providers: jsonParse(row.providers, []),
        preferences: jsonParse(row.preferences, {}) as UserPreferences,
        createdAt: new Date(row.created_at),
        updatedAt: new Date(row.updated_at)
    }
    if (row.display_name) {
        user.displayName = row.display_name
    }
    if (row.avatar_url) {
        user.avatarUrl = row.avatar_url
    }
    const lastLoginAt = dateOrUndefined(row.last_login_at)
    if (lastLoginAt) {
        user.lastLoginAt = lastLoginAt
    }
    return user
}

export interface FamilyRow {
    id: string
    name: string
    owner_user_id: string
    timezone: string
    plan: PlanId
    stripe_customer_id: string | null
    stripe_subscription_id: string | null
    stripe_subscription_status: string | null
    stripe_product_id: string | null
    stripe_subscription_read_at: string | null
    plan_period_end: string | null
    promo_ends_at: string | null
    promo_expired_at: string | null
    promo_expiry_claimed_at: string | null
    ai_advice_enabled: number
    ai_advice_pending_since: string | null
    timeline_retention_days: number | null
    created_at: string
    updated_at: string
}

export function familyFromRow(row: FamilyRow): Doc<FamilyDocument> {
    const family: Doc<FamilyDocument> = {
        _id: row.id,
        name: row.name,
        ownerUserId: row.owner_user_id,
        timezone: row.timezone,
        plan: row.plan,
        createdAt: new Date(row.created_at),
        updatedAt: new Date(row.updated_at)
    }
    if (row.stripe_customer_id) {
        family.stripeCustomerId = row.stripe_customer_id
    }
    if (row.stripe_subscription_id) {
        family.stripeSubscriptionId = row.stripe_subscription_id
    }
    if (row.stripe_subscription_status) {
        family.stripeSubscriptionStatus = row.stripe_subscription_status
    }
    if (row.stripe_product_id) {
        family.stripeProductId = row.stripe_product_id
    }
    if (row.stripe_subscription_read_at) {
        family.stripeSubscriptionReadAt = row.stripe_subscription_read_at
    }
    const planPeriodEnd = dateOrUndefined(row.plan_period_end)
    if (planPeriodEnd) {
        family.planPeriodEnd = planPeriodEnd
    }
    const promoEndsAt = dateOrUndefined(row.promo_ends_at)
    if (promoEndsAt) {
        family.promoEndsAt = promoEndsAt
    }
    const promoExpiredAt = dateOrUndefined(row.promo_expired_at)
    if (promoExpiredAt) {
        family.promoExpiredAt = promoExpiredAt
    }
    if (row.ai_advice_enabled) {
        family.aiAdviceEnabled = true
    }
    const aiAdvicePendingSince = dateOrUndefined(row.ai_advice_pending_since)
    if (aiAdvicePendingSince) {
        family.aiAdvicePendingSince = aiAdvicePendingSince
    }
    const retention = row.timeline_retention_days
    family.timelineRetentionDays = timelineRetentionOptions.includes(retention as TimelineRetentionDays) ? (retention as TimelineRetentionDays) : defaultTimelineRetentionDays
    return family
}

export interface FamilyInviteRow {
    id: string
    family_id: string
    email: string
    token_hash: string
    invited_by_user_id: string
    created_at: string
    expires_at: string
}

export function inviteFromRow(row: FamilyInviteRow): Doc<FamilyInviteDocument> {
    return {_id: row.id, familyId: row.family_id, email: row.email, tokenHash: row.token_hash, invitedByUserId: row.invited_by_user_id, createdAt: new Date(row.created_at), expiresAt: new Date(row.expires_at)}
}

export interface LoginTokenRow {
    id: string
    email: string
    token_hash: string
    redirect: string | null
    invite_token: string | null
    timezone: string | null
    created_at: string
    expires_at: string
}

export function loginTokenFromRow(row: LoginTokenRow): Doc<LoginTokenDocument> {
    const token: Doc<LoginTokenDocument> = {_id: row.id, email: row.email, tokenHash: row.token_hash, createdAt: new Date(row.created_at), expiresAt: new Date(row.expires_at)}
    if (row.redirect) {
        token.redirect = row.redirect
    }
    if (row.invite_token) {
        token.inviteToken = row.invite_token
    }
    if (row.timezone) {
        token.timezone = row.timezone
    }
    return token
}

export interface OAuthTransactionRow {
    id: string
    state_hash: string
    provider: AuthProvider
    code_verifier: string
    nonce: string | null
    redirect: string | null
    invite_token: string | null
    timezone: string | null
    created_at: string
    expires_at: string
}

export interface OAuthClientRow {
    id: string
    kind: "dcr" | "cimd"
    client_name: string
    client_uri: string | null
    redirect_uris: string
    token_endpoint_auth_method: OAuthClientDocument["tokenEndpointAuthMethod"]
    client_secret_hash: string | null
    created_at: string
    metadata_expires_at: string | null
}

export function oauthClientFromRow(row: OAuthClientRow): Doc<OAuthClientDocument> {
    const client: Doc<OAuthClientDocument> = {
        _id: row.id,
        kind: row.kind,
        clientName: row.client_name,
        redirectUris: jsonParse(row.redirect_uris, []),
        tokenEndpointAuthMethod: row.token_endpoint_auth_method,
        createdAt: new Date(row.created_at)
    }
    if (row.client_uri) {
        client.clientUri = row.client_uri
    }
    if (row.client_secret_hash) {
        client.clientSecretHash = row.client_secret_hash
    }
    const metadataExpiresAt = dateOrUndefined(row.metadata_expires_at)
    if (metadataExpiresAt) {
        client.metadataExpiresAt = metadataExpiresAt
    }
    return client
}

export interface OAuthAuthorizationRow {
    id: string
    request_hash: string | null
    client_id: string
    redirect_uri: string
    state: string | null
    code_challenge: string
    scope: string | null
    resource: string | null
    user_id: string | null
    code_hash: string | null
    created_at: string
    expires_at: string
}

export function oauthAuthorizationFromRow(row: OAuthAuthorizationRow): Doc<OAuthAuthorizationDocument> {
    const authorization: Doc<OAuthAuthorizationDocument> = {
        _id: row.id,
        clientId: row.client_id,
        redirectUri: row.redirect_uri,
        codeChallenge: row.code_challenge,
        createdAt: new Date(row.created_at),
        expiresAt: new Date(row.expires_at)
    }
    if (row.request_hash) {
        authorization.requestHash = row.request_hash
    }
    if (row.state) {
        authorization.state = row.state
    }
    if (row.scope) {
        authorization.scope = row.scope
    }
    if (row.resource) {
        authorization.resource = row.resource
    }
    if (row.user_id) {
        authorization.userId = row.user_id
    }
    if (row.code_hash) {
        authorization.codeHash = row.code_hash
    }
    return authorization
}

export interface McpConnectionRow {
    id: string
    user_id: string
    client_id: string
    client_name: string
    scope: string | null
    resource: string | null
    access_token_hash: string
    access_expires_at: string
    refresh_token_hash: string
    previous_refresh_token_hash: string | null
    refresh_expires_at: string
    created_at: string
    last_used_at: string | null
}

export function mcpConnectionFromRow(row: McpConnectionRow): Doc<McpConnectionDocument> {
    const connection: Doc<McpConnectionDocument> = {
        _id: row.id,
        userId: row.user_id,
        clientId: row.client_id,
        clientName: row.client_name,
        accessTokenHash: row.access_token_hash,
        accessExpiresAt: new Date(row.access_expires_at),
        refreshTokenHash: row.refresh_token_hash,
        refreshExpiresAt: new Date(row.refresh_expires_at),
        createdAt: new Date(row.created_at)
    }
    if (row.scope) {
        connection.scope = row.scope
    }
    if (row.resource) {
        connection.resource = row.resource
    }
    if (row.previous_refresh_token_hash) {
        connection.previousRefreshTokenHash = row.previous_refresh_token_hash
    }
    const lastUsedAt = dateOrUndefined(row.last_used_at)
    if (lastUsedAt) {
        connection.lastUsedAt = lastUsedAt
    }
    return connection
}

export function oauthFromRow(row: OAuthTransactionRow): Doc<OAuthTransactionDocument> {
    const transaction: Doc<OAuthTransactionDocument> = {_id: row.id, stateHash: row.state_hash, provider: row.provider, codeVerifier: row.code_verifier, createdAt: new Date(row.created_at), expiresAt: new Date(row.expires_at)}
    if (row.nonce) {
        transaction.nonce = row.nonce
    }
    if (row.redirect) {
        transaction.redirect = row.redirect
    }
    if (row.invite_token) {
        transaction.inviteToken = row.invite_token
    }
    if (row.timezone) {
        transaction.timezone = row.timezone
    }
    return transaction
}

export interface ChildRow {
    id: string
    family_id: string
    name: string
    age: number | null
    birth_year?: number | null
    birth_month?: number | null
    color: string
    config: string
    created_at: string
    updated_at: string
}

export function childFromRow(row: ChildRow): Doc<ChildDocument> {
    const child: Doc<ChildDocument> = {
        _id: row.id,
        familyId: row.family_id,
        name: row.name,
        color: row.color,
        config: {privacyMode: false, bonuses: null, locationSchedules: [], ...(JSON.parse(row.config) as Omit<ChildConfig, "privacyMode" | "bonuses" | "locationSchedules">)},
        createdAt: new Date(row.created_at),
        updatedAt: new Date(row.updated_at)
    }
    if (row.age !== null && row.age !== undefined) {
        child.age = Number(row.age)
    }
    if (row.birth_year !== null && row.birth_year !== undefined) {
        child.birthYear = Number(row.birth_year)
    }
    if (row.birth_month !== null && row.birth_month !== undefined) {
        child.birthMonth = Number(row.birth_month)
    }
    return child
}

export interface DeviceRow {
    id: string
    family_id: string
    child_id: string
    name: string
    platform: Platform
    model: string | null
    os_version: string | null
    app_version: string | null
    status: "pending" | "active"
    pairing_code_hash: string | null
    pairing_code_expires_at: string | null
    token_hash: string | null
    push_token: string | null
    push_provider: string | null
    protection: string
    last_seen_at: string | null
    last_heartbeat: string | null
    last_location: string | null
    last_auto_location_at?: string | null
    location_requested_at: string | null
    last_ssid: string | null
    apps: string
    apps_synced_at: string | null
    paired_at: string | null
    allow_all_apps_until: string | null
    force_blocked?: number | null
    force_blocked_until?: string | null
    created_at: string
    updated_at: string
}

export function deviceFromRow(row: DeviceRow): Doc<DeviceDocument> {
    const device: Doc<DeviceDocument> = {
        _id: row.id,
        familyId: row.family_id,
        childId: row.child_id,
        name: row.name,
        platform: row.platform,
        status: row.status,
        protection: protectionFromJson(row.protection),
        apps: jsonParse(row.apps, []) as InstalledApp[],
        allowAllAppsUntil: row.allow_all_apps_until ? new Date(row.allow_all_apps_until) : null,
        forceBlocked: Boolean(row.force_blocked),
        forceBlockedUntil: row.force_blocked_until ? new Date(row.force_blocked_until) : null,
        createdAt: new Date(row.created_at),
        updatedAt: new Date(row.updated_at)
    }
    if (row.model) {
        device.model = row.model
    }
    if (row.os_version) {
        device.osVersion = row.os_version
    }
    if (row.app_version) {
        device.appVersion = row.app_version
    }
    if (row.pairing_code_hash) {
        device.pairingCodeHash = row.pairing_code_hash
    }
    const pairingCodeExpiresAt = dateOrUndefined(row.pairing_code_expires_at)
    if (pairingCodeExpiresAt) {
        device.pairingCodeExpiresAt = pairingCodeExpiresAt
    }
    if (row.token_hash) {
        device.tokenHash = row.token_hash
    }
    if (row.push_token) {
        device.pushToken = row.push_token
    }
    if (row.push_provider) {
        device.pushProvider = row.push_provider
    }
    const lastSeenAt = dateOrUndefined(row.last_seen_at)
    if (lastSeenAt) {
        device.lastSeenAt = lastSeenAt
    }
    if (row.last_heartbeat) {
        device.lastHeartbeat = heartbeatFromJson(row.last_heartbeat)
    }
    if (row.last_location) {
        device.lastLocation = locationFromJson(row.last_location)
    }
    if (row.last_auto_location_at) device.lastAutoLocationAt = new Date(row.last_auto_location_at)
    const locationRequestedAt = dateOrUndefined(row.location_requested_at)
    if (locationRequestedAt) {
        device.locationRequestedAt = locationRequestedAt
    }
    if (row.last_ssid !== null && row.last_ssid !== undefined) {
        device.lastSsid = row.last_ssid
    }
    const appsSyncedAt = dateOrUndefined(row.apps_synced_at)
    if (appsSyncedAt) {
        device.appsSyncedAt = appsSyncedAt
    }
    const pairedAt = dateOrUndefined(row.paired_at)
    if (pairedAt) {
        device.pairedAt = pairedAt
    }
    return device
}

export function deviceInsert(device: Doc<DeviceDocument>): {columns: string; params: (string | number | null)[]} {
    return {
        columns:
            "id, family_id, child_id, name, platform, model, os_version, app_version, status, pairing_code_hash, pairing_code_expires_at, token_hash, push_token, push_provider, protection, last_seen_at, last_heartbeat, last_location, last_auto_location_at, location_requested_at, last_ssid, apps, apps_synced_at, paired_at, allow_all_apps_until, force_blocked, force_blocked_until, created_at, updated_at",
        params: [
            device._id,
            device.familyId,
            device.childId,
            device.name,
            device.platform,
            device.model ?? null,
            device.osVersion ?? null,
            device.appVersion ?? null,
            device.status,
            device.pairingCodeHash ?? null,
            device.pairingCodeExpiresAt ? iso(device.pairingCodeExpiresAt) : null,
            device.tokenHash ?? null,
            device.pushToken ?? null,
            device.pushProvider ?? null,
            protectionToJson(device.protection),
            device.lastSeenAt ? iso(device.lastSeenAt) : null,
            device.lastHeartbeat ? heartbeatToJson(device.lastHeartbeat) : null,
            device.lastLocation ? locationToJson(device.lastLocation) : null,
            device.lastAutoLocationAt ? iso(device.lastAutoLocationAt) : null,
            device.locationRequestedAt ? iso(device.locationRequestedAt) : null,
            device.lastSsid ?? null,
            jsonText(device.apps ?? []),
            device.appsSyncedAt ? iso(device.appsSyncedAt) : null,
            device.pairedAt ? iso(device.pairedAt) : null,
            device.allowAllAppsUntil ? iso(device.allowAllAppsUntil) : null,
            device.forceBlocked ? 1 : 0,
            device.forceBlockedUntil ? iso(device.forceBlockedUntil) : null,
            iso(device.createdAt),
            iso(device.updatedAt)
        ]
    }
}

export function locationSaveCondition(location: GeoLocation, now: Date, autoAfter?: Date): {sql: string; params: (string | number | null)[]} {
    const sql = " AND (last_location IS NULL OR json_extract(last_location, '$.at') <= ? OR json_extract(last_location, '$.at') > MAX(?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')))"
    const params = [location.at.toISOString(), now.toISOString()]
    return autoAfter ? {sql: sql + " AND (last_auto_location_at IS NULL OR last_auto_location_at <= ?)", params: [...params, autoAfter.toISOString()]} : {sql, params}
}

export function locationAddressCondition(location: GeoLocation): {sql: string; params: (string | number | null)[]} {
    return {
        sql: " AND json_extract(last_location, '$.at') = ? AND json_extract(last_location, '$.latitude') = ? AND json_extract(last_location, '$.longitude') = ? AND json_extract(last_location, '$.accuracyMeters') = ?",
        params: [location.at.toISOString(), location.latitude, location.longitude, location.accuracyMeters]
    }
}

export interface DevicePatch {
    name?: string
    childId?: string
    model?: string | null
    osVersion?: string | null
    appVersion?: string | null
    status?: "pending" | "active"
    pairingCodeHash?: string | null
    pairingCodeExpiresAt?: Date | null
    tokenHash?: string | null
    pushToken?: string | null
    pushProvider?: string | null
    protection?: ProtectionState
    lastSeenAt?: Date | null
    lastHeartbeat?: DeviceHeartbeatInfo | null
    lastLocation?: GeoLocation | null
    lastAutoLocationAt?: Date | null
    locationRequestedAt?: Date | null
    lastSsid?: string | null
    apps?: InstalledApp[]
    appsSyncedAt?: Date | null
    pairedAt?: Date | null
    allowAllAppsUntil?: Date | null
    forceBlocked?: boolean
    forceBlockedUntil?: Date | null
    updatedAt?: Date
}

function assign(column: string, value: string | number | null | undefined, columns: string[], params: (string | number | null)[]) {
    if (value === undefined) {
        return
    }
    columns.push(`${column} = ?`)
    params.push(value)
}

function dateColumn(value: Date | null | undefined): string | null | undefined {
    if (value === undefined) {
        return undefined
    }
    return value ? value.toISOString() : null
}

// SET clause for a partial device update. Undefined fields are left untouched; null clears a column.
export function deviceSet(patch: DevicePatch): {sql: string; params: (string | number | null)[]} {
    const columns: string[] = []
    const params: (string | number | null)[] = []
    assign("name", patch.name, columns, params)
    assign("child_id", patch.childId, columns, params)
    assign("model", patch.model, columns, params)
    assign("os_version", patch.osVersion, columns, params)
    assign("app_version", patch.appVersion, columns, params)
    assign("status", patch.status, columns, params)
    assign("pairing_code_hash", patch.pairingCodeHash, columns, params)
    assign("pairing_code_expires_at", dateColumn(patch.pairingCodeExpiresAt), columns, params)
    assign("token_hash", patch.tokenHash, columns, params)
    assign("push_token", patch.pushToken, columns, params)
    assign("push_provider", patch.pushProvider, columns, params)
    if (patch.protection) {
        assign("protection", protectionToJson(patch.protection), columns, params)
    }
    assign("last_seen_at", dateColumn(patch.lastSeenAt), columns, params)
    if (patch.lastHeartbeat && patch.lastHeartbeat.missingPermissions === undefined) {
        columns.push("last_heartbeat = json_patch(?, json_object('missingPermissions', json_extract(last_heartbeat, '$.missingPermissions')))")
        params.push(heartbeatToJson(patch.lastHeartbeat))
    } else if (patch.lastHeartbeat !== undefined) {
        assign("last_heartbeat", patch.lastHeartbeat ? heartbeatToJson(patch.lastHeartbeat) : null, columns, params)
    }
    if (patch.lastLocation !== undefined) {
        assign("last_location", patch.lastLocation ? locationToJson(patch.lastLocation) : null, columns, params)
    }
    assign("last_auto_location_at", dateColumn(patch.lastAutoLocationAt), columns, params)
    assign("location_requested_at", dateColumn(patch.locationRequestedAt), columns, params)
    assign("last_ssid", patch.lastSsid, columns, params)
    if (patch.apps) {
        assign("apps", jsonText(patch.apps), columns, params)
    }
    assign("apps_synced_at", dateColumn(patch.appsSyncedAt), columns, params)
    assign("paired_at", dateColumn(patch.pairedAt), columns, params)
    assign("allow_all_apps_until", dateColumn(patch.allowAllAppsUntil), columns, params)
    if (patch.forceBlocked !== undefined) {
        assign("force_blocked", patch.forceBlocked ? 1 : 0, columns, params)
    }
    assign("force_blocked_until", dateColumn(patch.forceBlockedUntil), columns, params)
    assign("updated_at", dateColumn(patch.updatedAt), columns, params)
    return {sql: columns.join(", "), params}
}

export interface UsageDayRow {
    id: string
    family_id: string
    child_id: string
    date: string
    devices: string
    extra_minutes: number
    extra_time_request_ids: string
    updated_at: string
}

export function usageDayFromRow(row: UsageDayRow): Doc<UsageDayDocument> {
    const grants = jsonParse(row.extra_time_request_ids, {}) as Record<string, true>
    const day: Doc<UsageDayDocument> = {
        _id: row.id,
        familyId: row.family_id,
        childId: row.child_id,
        date: row.date,
        devices: jsonParse(row.devices, {}),
        extraMinutes: Number(row.extra_minutes),
        updatedAt: new Date(row.updated_at)
    }
    if (Object.keys(grants).length) {
        day.extraTimeRequestIds = grants
    }
    return day
}

export interface AppUsageRow {
    date: string
    used_seconds: number
}

export function appUsageFromRow(row: {id: string; family_id: string; child_id: string; device_id: string; date: string; app_id: string; used_seconds: number; updated_at: string}): Doc<AppUsageDocument> {
    return {_id: row.id, familyId: row.family_id, childId: row.child_id, deviceId: row.device_id, date: row.date, appId: row.app_id, usedSeconds: Number(row.used_seconds), updatedAt: new Date(row.updated_at)}
}

export interface DeviceCommandRow {
    id: string
    family_id: string
    device_id: string
    type: DeviceCommandType
    payload: string
    time_request_id: string | null
    dedupe_key: string | null
    created_at: string
    acked_at: string | null
    result: string | null
    error: string | null
}

export function commandFromRow(row: DeviceCommandRow): Doc<DeviceCommandDocument> {
    const command: Doc<DeviceCommandDocument> = {_id: row.id, familyId: row.family_id, deviceId: row.device_id, type: row.type, payload: jsonParse(row.payload, {}), createdAt: new Date(row.created_at)}
    if (row.time_request_id) {
        command.timeRequestId = row.time_request_id
    }
    if (row.dedupe_key) {
        command.dedupeKey = row.dedupe_key
    }
    const ackedAt = dateOrUndefined(row.acked_at)
    if (ackedAt) {
        command.ackedAt = ackedAt
    }
    if (row.result) {
        command.result = row.result
    }
    if (row.error) {
        command.error = row.error
    }
    return command
}

export interface TimeRequestRow {
    id: string
    family_id: string
    child_id: string
    device_id: string
    date: string
    minutes: number
    status: TimeRequestStatus
    pending_date: string | null
    token_hash: string
    created_at: string
    expires_at: string
    decided_at: string | null
    decided_by_user_id: string | null
}

export function timeRequestFromRow(row: TimeRequestRow): Doc<TimeRequestDocument> {
    const request: Doc<TimeRequestDocument> = {
        _id: row.id,
        familyId: row.family_id,
        childId: row.child_id,
        deviceId: row.device_id,
        date: row.date,
        minutes: Number(row.minutes),
        status: row.status,
        tokenHash: row.token_hash,
        createdAt: new Date(row.created_at),
        expiresAt: new Date(row.expires_at)
    }
    if (row.pending_date) {
        request.pendingDate = row.pending_date
    }
    const decidedAt = dateOrUndefined(row.decided_at)
    if (decidedAt) {
        request.decidedAt = decidedAt
    }
    if (row.decided_by_user_id) {
        request.decidedByUserId = row.decided_by_user_id
    }
    return request
}

export interface EventRow {
    id: string
    family_id: string
    child_id: string
    device_id: string | null
    type: EventType
    data: string
    at: string
    created_at: string
    dedupe_key: string | null
}

export function eventFromRow(row: EventRow): Doc<EventDocument> {
    const event: Doc<EventDocument> = {_id: row.id, familyId: row.family_id, childId: row.child_id, type: row.type, data: jsonParse(row.data, {}), at: new Date(row.at), createdAt: new Date(row.created_at)}
    if (row.device_id) {
        event.deviceId = row.device_id
    }
    if (row.dedupe_key) {
        event.dedupeKey = row.dedupe_key
    }
    return event
}

export interface NotificationRow {
    id: string
    family_id: string
    type: NotificationType
    title: string
    message: string
    child_id: string | null
    device_id: string | null
    created_at: string
    read_at: string | null
    i18n: string | null
}

export function notificationFromRow(row: NotificationRow): Doc<NotificationDocument> {
    const notification: Doc<NotificationDocument> = {_id: row.id, familyId: row.family_id, type: row.type, title: row.title, message: row.message, createdAt: new Date(row.created_at)}
    if (row.child_id) {
        notification.childId = row.child_id
    }
    if (row.device_id) {
        notification.deviceId = row.device_id
    }
    const readAt = dateOrUndefined(row.read_at)
    if (readAt) {
        notification.readAt = readAt
    }
    if (row.i18n) {
        notification.i18n = jsonParse(row.i18n, undefined) as NotificationI18n | undefined
    }
    return notification
}

export interface WebhookEventRow {
    id: string
    event_id: string
    processed_at: string
}

export function webhookFromRow(row: WebhookEventRow): Doc<WebhookEventDocument> {
    return {_id: row.id, eventId: row.event_id, processedAt: new Date(row.processed_at)}
}

export interface AiRecommendationRow {
    id: string
    family_id: string
    child_id: string
    child_age: number
    locale: Locale
    provider: string
    model: string
    lookback_days: number
    summary: string
    insights: string
    actions: string
    created_at: string
}

export function aiRecommendationFromRow(row: AiRecommendationRow): Doc<AiRecommendationDocument> {
    return {
        _id: row.id,
        familyId: row.family_id,
        childId: row.child_id,
        childAge: Number(row.child_age),
        locale: row.locale,
        provider: row.provider,
        model: row.model,
        lookbackDays: Number(row.lookback_days),
        summary: row.summary,
        insights: jsonParse<string[]>(row.insights, []),
        actions: jsonParse<AiRecommendationAction[]>(row.actions, []),
        createdAt: new Date(row.created_at)
    }
}
