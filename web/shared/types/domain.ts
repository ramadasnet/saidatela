// Domain types shared by the server, the dashboard and the device API.
import type {Locale, MessageKey, MessageParams} from "../i18n"
import type {MeasurementSystem} from "../measurement"

// A stored document. Identifiers are UUID strings.
export type Doc<T> = T & {_id: string}

export type Platform = "android" | "ios" | "windows" | "macos"
export type PlanId = "free" | "plus" | "max"
// Valid family-wide timeline event retention windows in days (6 months is Max-only; 3 months is the default).
export const timelineRetentionOptions = [180, 90, 30, 14, 7] as const
export type TimelineRetentionDays = (typeof timelineRetentionOptions)[number]
export const defaultTimelineRetentionDays: TimelineRetentionDays = 90
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun"
export type AppPolicy = "allow_always" | "block"
export type ScheduleAction = "allow_only" | "block_all"
export type ProtectionMethod = "code"
export type AuthProvider = "google" | "microsoft" | "apple"
export type DeviceCommandType = "locate" | "sync" | "extra_time" | "reactivate"
export type EventType =
    | "app_installed"
    | "app_used"
    | "wifi_connected"
    | "wifi_disconnected"
    | "vpn_connected"
    | "protection_disabled"
    | "protection_enabled"
    | "extra_time"
    | "extra_time_revoked"
    | "device_paired"
    | "device_removed"
    | "location_updated"
    | "time_requested"
    | "time_request_decided"
    | "app_blocked"
    | "apps_allowed"
    | "bonus_used"
    | "privacy_mode_changed"
    | "setting_changed"
    | "battery_low"
    | "permission_removed"
export type NotificationType = "protection_paused" | "bonus_used" | "protection_tampered" | "device_paired" | "plan_changed" | "member_joined" | "time_requested" | "time_request_decided" | "ai_advice_disabled"
export const notificationLevels = ["all", "important"] as const
export type NotificationLevel = (typeof notificationLevels)[number]
export const defaultNotificationLevel: NotificationLevel = "all"
export const importantNotificationTypes: readonly NotificationType[] = ["protection_tampered", "device_paired", "plan_changed", "member_joined", "ai_advice_disabled"]

export function isImportantNotification(type: NotificationType): boolean {
    return importantNotificationTypes.includes(type)
}

export type TimeRequestStatus = "pending" | "approved" | "denied" | "expired"

// Device settings whose on / off changes the clients report as `setting_changed` events.
export const deviceSettings = ["location", "wifi", "mobile_data"] as const
export type DeviceSetting = (typeof deviceSettings)[number]

export const devicePermissions = ["usage_access", "accessibility", "overlay", "device_admin", "notifications", "location", "background_location", "battery", "vpn", "screen_time", "next_dns", "background_service", "standard_account"] as const
export type DevicePermission = (typeof devicePermissions)[number]

export const weekdays: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

// Allowed time of day, HH:MM inclusive start and exclusive end.
export interface ClockWindow {
    start: string
    end: string
}

export interface AppPolicyEntry {
    appId: string
    policy: AppPolicy
}

export interface Schedule {
    id: string
    name: string
    days: Weekday[]
    start: string
    end: string
    action: ScheduleAction
    apps: string[]
}

export interface LocationSchedule extends Pick<Schedule, "id" | "name" | "days" | "start" | "end"> {
    latitude: number
    longitude: number
    radiusMeters: number
}

export const locationScheduleRadius = {min: 50, max: 5000}

export interface HolidayMode {
    enabled: boolean
    startDate: string
    endDate: string
    dailyLimitMinutes: number | null
    window: ClockWindow | null
}

export interface SystemPolicies {
    settingsBlocked: boolean
    storeBlocked: boolean
}

export interface NextDnsConfig {
    enabled: boolean
    code: string
}

// Complete configuration of a child, applied to all of the child's devices.
export interface ChildConfig {
    privacyMode: boolean
    dailyLimitMinutes: Record<Weekday, number | null>
    windows: Record<Weekday, ClockWindow | null>
    holiday: HolidayMode | null
    apps: AppPolicyEntry[]
    system: SystemPolicies
    nextDns: NextDnsConfig | null
    schedules: Schedule[]
    locationSchedules: LocationSchedule[]
    // Self-service time bonuses the child can use when the allowance is exhausted. Null when none.
    bonuses: BonusConfig | null
}

export type BonusPeriod = "week" | "month"

export interface BonusConfig {
    // Bonuses per period, minutes added by each bonus and the most a child can use on one day.
    count: number
    period: BonusPeriod
    minutes: number
    maxPerDay: number
    // Whether the child may still ask the guardians for more time (missing on older configs means yes).
    timeRequests?: boolean
}

export interface ProtectionState {
    active: boolean
    disabledAt: Date | null
    disabledBy: ProtectionMethod | null
    reactivateAt: Date | null
}

export interface InstalledApp {
    appId: string
    name: string
    version?: string
}

export interface GeoLocation {
    address?: string
    latitude: number
    longitude: number
    accuracyMeters: number
    at: Date
}

// ---- Stored documents ----

// Parent account preferences.
export interface UserPreferences {
    // Language of the emails and of the dashboard; set when the parent picks a language or signs in.
    locale?: Locale
    measurementSystem?: MeasurementSystem
    notificationLevel?: NotificationLevel
    // When the parent allowed support to view the family data, and when that consent ends (ISO instants).
    supportAccessGrantedAt?: string | null
    supportAccessExpiresAt?: string | null
}

export interface UserDocument {
    _id?: string
    email: string
    displayName?: string
    avatarUrl?: string
    familyId: string
    providers: {provider: AuthProvider; externalId: string}[]
    preferences?: UserPreferences
    createdAt: Date
    updatedAt: Date
    lastLoginAt?: Date
}

export interface FamilyDocument {
    _id?: string
    name: string
    ownerUserId: string
    timezone: string
    plan: PlanId
    stripeCustomerId?: string
    stripeSubscriptionId?: string
    stripeSubscriptionStatus?: string
    stripeProductId?: string
    // When the Stripe subscription copy last applied was read (Stripe subscriptions carry no update time).
    stripeSubscriptionReadAt?: string
    planPeriodEnd?: Date
    // Instant until which this family receives the free promo plan, granted on signup while billing is unset.
    promoEndsAt?: Date
    // End of the free promo already processed for this family by the promoExpiry job.
    promoExpiredAt?: Date
    // Parents opted in to the weekly AI advice for the children.
    aiAdviceEnabled?: boolean
    // First advice with suggested changes since a parent last applied one. Unset while nothing is ignored.
    aiAdvicePendingSince?: Date
    // Family-wide retention window for timeline events in days (defaults to 90; 180 requires Max).
    timelineRetentionDays?: TimelineRetentionDays
    createdAt: Date
    updatedAt: Date
}

export interface FamilyInviteDocument {
    _id?: string
    familyId: string
    email: string
    tokenHash: string
    invitedByUserId: string
    createdAt: Date
    expiresAt: Date
}

export interface SessionDocument {
    _id?: string
    userId: string
    tokenHash: string
    createdAt: Date
    expiresAt: Date
}

export interface LoginTokenDocument {
    _id?: string
    email: string
    tokenHash: string
    redirect?: string
    inviteToken?: string
    timezone?: string
    createdAt: Date
    expiresAt: Date
}

export interface OAuthTransactionDocument {
    _id?: string
    stateHash: string
    provider: AuthProvider
    codeVerifier: string
    nonce?: string
    redirect?: string
    inviteToken?: string
    timezone?: string
    createdAt: Date
    expiresAt: Date
}

// An MCP client: registered dynamically (kind "dcr") or described by a Client ID Metadata
// Document fetched from its https client_id (kind "cimd").
export interface OAuthClientDocument {
    _id?: string
    kind: "dcr" | "cimd"
    clientName: string
    clientUri?: string
    redirectUris: string[]
    tokenEndpointAuthMethod: "none" | "client_secret_post" | "client_secret_basic"
    clientSecretHash?: string
    createdAt: Date
    // CIMD rows only: when the cached metadata must be fetched again.
    metadataExpiresAt?: Date
}

// A pending consent request, turned into a single-use authorization code on approval.
// requestHash is cleared on approval so the consent URL stops working.
export interface OAuthAuthorizationDocument {
    _id?: string
    requestHash?: string
    clientId: string
    redirectUri: string
    state?: string
    codeChallenge: string
    scope?: string
    resource?: string
    userId?: string
    codeHash?: string
    createdAt: Date
    expiresAt: Date
}

// An approved MCP client connection with a rotating refresh token. The previous refresh hash is
// kept so a client retrying after a lost token response can still complete the rotation.
export interface McpConnectionDocument {
    _id?: string
    userId: string
    clientId: string
    clientName: string
    scope?: string
    resource?: string
    accessTokenHash: string
    accessExpiresAt: Date
    refreshTokenHash: string
    previousRefreshTokenHash?: string
    refreshExpiresAt: Date
    createdAt: Date
    lastUsedAt?: Date
}

export interface ChildDocument {
    _id?: string
    familyId: string
    name: string
    age?: number
    birthYear?: number
    birthMonth?: number
    color: string
    config: ChildConfig
    createdAt: Date
    updatedAt: Date
}

// Concrete configuration change proposed by the AI advisor that a guardian can apply in one click.
export type AiActionChange =
    | {type: "set_daily_limits"; days: Weekday[]; limitMinutes: number | null}
    | {type: "set_allowed_hours"; days: Weekday[]; window: ClockWindow | null}
    | {type: "set_app_policy"; appId: string; appName?: string; policy: AppPolicy | "default"}
    | {type: "set_system_policy"; settingsBlocked?: boolean; storeBlocked?: boolean}
    | {type: "add_schedule"; name: string; days: Weekday[]; start: string; end: string; action: ScheduleAction; apps: string[]}
    | {type: "set_bonuses"; bonuses: BonusConfig | null}

export interface AiRecommendationAction {
    id: string
    title: string
    reason: string
    change: AiActionChange
    appliedAt?: string
}

// Latest weekly AI advice and one-click actions generated for one child.
export interface AiRecommendationDocument {
    _id?: string
    familyId: string
    childId: string
    childAge: number
    locale: Locale
    provider: string
    model: string
    lookbackDays: number
    summary: string
    insights: string[]
    actions: AiRecommendationAction[]
    createdAt: Date
}

export interface DeviceHeartbeatInfo {
    foregroundApp?: string
    batteryLevel?: number
    // Last reported battery level, kept when a heartbeat omits it. Server-only baseline for the low-battery event.
    lastBatteryLevel?: number
    network?: {type: string; ssid?: string | null}
    // Server-only timeline baseline, carried across consecutive network reports. `observedAt` is when the SSID was last
    // seen, `awaySince` when an outage started and `returnedAt` when a heartbeat first saw the device back on Wi-Fi.
    wifiTimeline?: {ssid: string; observedAt?: number; awaySince?: number; returnedAt?: number; disconnected?: true}
    vpn?: {active: boolean; name?: string | null}
    missingPermissions?: DevicePermission[]
    dnsMode?: DnsMode
    at: Date
}

export const dnsModes = ["private_dns", "vpn", "none"] as const
export type DnsMode = (typeof dnsModes)[number]

export interface DeviceDocument {
    _id?: string
    familyId: string
    childId: string
    name: string
    platform: Platform
    model?: string
    osVersion?: string
    appVersion?: string
    status: "pending" | "active"
    pairingCodeHash?: string
    pairingCodeExpiresAt?: Date
    tokenHash?: string
    pushToken?: string
    pushProvider?: string
    protection: ProtectionState
    lastSeenAt?: Date
    lastHeartbeat?: DeviceHeartbeatInfo
    lastLocation?: GeoLocation
    lastAutoLocationAt?: Date
    locationRequestedAt?: Date
    lastSsid?: string
    apps: InstalledApp[]
    appsSyncedAt?: Date
    pairedAt?: Date
    // While this instant is still in the future, app blocks, schedules and system blocks are lifted on this device only.
    allowAllAppsUntil?: Date | null
    // Manual guardian override blocking the device until unblocked or until the next planned schedule starts.
    forceBlocked?: boolean
    forceBlockedUntil?: Date | null
    createdAt: Date
    updatedAt: Date
}

// Aggregated usage for one child on one local date. `devices` maps device id to used seconds.
export interface UsageDayDocument {
    _id?: string
    familyId: string
    childId: string
    date: string
    devices: Record<string, number>
    extraMinutes: number
    // Request ids already included in `extraMinutes`, preventing approval retries from granting twice.
    extraTimeRequestIds?: Record<string, true>
    updatedAt: Date
}

// Running per-app total for one device on one local date. App ids contain dots, so they are a field, not a map key.
export interface AppUsageDocument {
    _id?: string
    familyId: string
    childId: string
    deviceId: string
    date: string
    appId: string
    usedSeconds: number
    updatedAt: Date
}

export interface DeviceCommandDocument {
    _id?: string
    familyId: string
    deviceId: string
    type: DeviceCommandType
    payload: Record<string, unknown>
    // Present for commands resulting from an approved time request, making retries idempotent per device.
    timeRequestId?: string
    // Idempotency marker (`<deviceId>:<timeRequestId>`) enforced by a sparse unique index, so an
    // approval retry can repair command delivery without ever enqueuing a duplicate.
    dedupeKey?: string
    createdAt: Date
    ackedAt?: Date
    result?: string
    error?: string
}

// A child's request for more screen time, decided once by a parent via email link or dashboard.
export interface TimeRequestDocument {
    _id?: string
    familyId: string
    childId: string
    deviceId: string
    date: string
    minutes: number
    status: TimeRequestStatus
    // Local date while the request is pending. Removed when it is decided or expires; a sparse unique index
    // allows exactly one pending request per child and day without relying on partial-index support.
    pendingDate?: string
    tokenHash: string
    createdAt: Date
    expiresAt: Date
    decidedAt?: Date
    decidedByUserId?: string
}

export interface EventDocument {
    _id?: string
    familyId: string
    childId: string
    deviceId?: string
    type: EventType
    data: Record<string, unknown>
    at: Date
    createdAt: Date
    // Idempotency marker enforced by a sparse unique index, used where an event must be emitted
    // exactly once across retries (for example the extra_time event of an approved time request).
    dedupeKey?: string
}

// Translation keys and parameters of a notification, rendered in the reader's language.
export interface NotificationI18n {
    title: MessageKey
    message: MessageKey
    params?: MessageParams
}

export interface NotificationDocument {
    _id?: string
    familyId: string
    type: NotificationType
    // English text, kept for notifications stored before translations and for logs.
    title: string
    message: string
    i18n?: NotificationI18n
    childId?: string
    deviceId?: string
    createdAt: Date
    readAt?: Date
}

export interface WebhookEventDocument {
    _id?: string
    eventId: string
    processedAt: Date
}
