// JSON payloads exchanged between the server, the dashboard and the child apps.
import type {Locale} from "../i18n"
import type {MeasurementSystem} from "../measurement"
import type {
    AiRecommendationAction,
    AppPolicy,
    BonusConfig,
    ChildConfig,
    ClockWindow,
    DeviceCommandType,
    DeviceHeartbeatInfo,
    EventType,
    NotificationLevel,
    NotificationType,
    PlanId,
    Platform,
    ProtectionMethod,
    TimelineRetentionDays,
    Weekday
} from "./domain"

// ---- Parent dashboard ----

export interface SessionUser {
    id: string
    email: string
    displayName?: string
    avatarUrl?: string
    familyId: string
    isOwner: boolean
    measurementSystem: MeasurementSystem
}

// A connected MCP client as listed on the account page.
export interface McpConnectionSummary {
    id: string
    clientName: string
    clientHost: string
    createdAt: string
    lastUsedAt?: string
}

// Account preferences for the signed-in parent.
export interface AccountSummary {
    id: string
    familyId: string
    email: string
    displayName?: string
    mcpAvailable: boolean
    billingConfigured: boolean
    mcpEndpoint: string
    mcpConnections: McpConnectionSummary[]
    locale?: Locale
    measurementSystem: MeasurementSystem
    notificationLevel: NotificationLevel
    // Active consent for Saidatela support to view the family data; null when absent or lapsed.
    supportAccess: {grantedAt: string; expiresAt: string} | null
    supportAccessDays: number
}

export interface PlanLimits {
    name: string
    parents: number
    children: number
    devicesPerChild: number
    customSchedules: boolean
    locationSchedules: boolean
    autoLocation: boolean
    aiAdvice: boolean
    mcp: boolean
    timelineRetentionDays: number
    priceEur: number
}

// Public plans payload returned by GET /api/plans: live prices, billing availability and active signup promo.
// Answer of POST /api/billing/checkout: the checkout to open, the cost of a plan change to confirm, or the applied change.
export type CheckoutResponse = {url: string} | {change: {dueNow: number; currency: string}} | {changed: true}

export interface PlansResponse {
    plans: Record<PlanId, PlanLimits>
    billingConfigured: boolean
    promo: {plan: Exclude<PlanId, "free">; endsAt: string} | null
}

export interface FamilyMember {
    id: string
    email: string
    displayName?: string
    avatarUrl?: string
    isOwner: boolean
}

export interface FamilyInvite {
    id: string
    email: string
    expiresAt: string
}

export interface FamilySummary {
    id: string
    name: string
    timezone: string
    plan: PlanId
    // Plan the family pays for, lower than `plan` while the promo lifts it.
    paidPlan: PlanId
    limits: PlanLimits
    subscriptionStatus?: string
    planPeriodEnd?: string
    // Set while the plan is granted for free by the promo, until this instant.
    promoEndsAt?: string
    // Weekly AI advice: whether it is on (and included in the plan), and when it is generated.
    aiAdvice: {enabled: boolean; weekday: Weekday; time: string}
    // Effective family-wide retention window for timeline events in days.
    timelineRetentionDays: TimelineRetentionDays
    members: FamilyMember[]
    invites: FamilyInvite[]
    // unprotectedDevices counts paired devices outside the plan's children/devices-per-child coverage.
    usage: {children: number; parents: number; unprotectedDevices: number}
}

export interface ProtectionSummary {
    active: boolean
    disabledAt: string | null
    disabledBy: ProtectionMethod | null
    reactivateAt: string | null
}

export interface DeviceSummary {
    id: string
    childId: string
    name: string
    platform: Platform
    model?: string
    osVersion?: string
    appVersion?: string
    status: "pending" | "active"
    online: boolean
    protection: ProtectionSummary
    lastSeenAt?: string
    lastHeartbeat?: Omit<DeviceHeartbeatInfo, "at" | "lastBatteryLevel" | "wifiTimeline"> & {at: string}
    lastLocation?: {latitude: number; longitude: number; accuracyMeters: number; at: string; address?: string}
    locationRequestedAt?: string
    appsCount: number
    // ISO instant until which app restrictions are lifted on this device, when still in the future.
    allowAllAppsUntil?: string
    // True while a guardian's manual block is active on this device.
    forceBlocked: boolean
    // ISO instant when the next planned schedule starts and lifts the manual block, if any.
    forceBlockedUntil?: string
    // True when the family's plan covers this paired device. Uncovered devices keep pairing but enforce nothing.
    entitled: boolean
    pairing?: {code: string; qr: string; expiresAt: string}
}

export interface ChildSummary {
    id: string
    name: string
    age?: number
    birthYear?: number
    birthMonth?: number
    color: string
    config: ChildConfig
    devices: DeviceSummary[]
    today: {date: string; weekday: Weekday; dailyLimitMinutes: number | null; window: ClockWindow | null; holiday: boolean; usedSeconds: number; extraMinutes: number; remainingSeconds: number | null; blockedUntil: {date: string; time: string} | null}
    apps: {appId: string; name: string; platforms: Platform[]}[]
    bonuses: BonusStatus | null
    createdAt: string
    updatedAt: string
}

// Latest weekly AI recommendation of a child, shown on the dashboard overview.
export interface AiRecommendationSummary {
    id: string
    childId: string
    summary: string
    insights: string[]
    actions: AiRecommendationAction[]
    createdAt: string
}

export interface TimelineEvent {
    id: string
    childId: string
    deviceId?: string
    deviceName?: string
    type: EventType
    data: Record<string, unknown>
    at: string
}

export interface UsageDaySummary {
    date: string
    usedSeconds: number
    extraMinutes: number
    dailyLimitMinutes: number | null
}

export interface DashboardNotification {
    id: string
    type: NotificationType
    title: string
    message: string
    childId?: string
    deviceId?: string
    createdAt: string
    readAt?: string
}

// A child's extra-time request as shown in the parents dashboard.
export interface TimeRequestSummary {
    id: string
    childId: string
    childName?: string
    deviceId: string
    deviceName?: string
    date: string
    minutes: number
    status: "pending" | "approved" | "denied" | "expired"
    createdAt: string
    decidedAt?: string
}

// ---- Device API (see docs/device-api.md) ----

export interface DeviceStateAllowance {
    date: string
    dailyLimitSeconds: number | null
    extraSeconds: number
    usedSeconds: number
    remainingSeconds: number | null
    holiday: boolean
}

export interface DeviceCommand {
    id: string
    type: DeviceCommandType
    payload: Record<string, unknown>
    createdAt: string
}

// Child configuration plus server-managed request choices, supplied on every device-state response.
export type DeviceStateConfig = ChildConfig & {extraTimePresets: number[]; autoLocation: boolean; appUsedAfterSeconds: number}

export interface DeviceState {
    revision: string
    serverTime: string
    timezone: string
    device: {id: string; name: string; platform: Platform; childId: string; childName: string}
    protection: ProtectionSummary
    // False when the family plan does not cover this device: clients must enforce nothing.
    restricted: boolean
    allowance: DeviceStateAllowance
    window: ClockWindow | null
    config: DeviceStateConfig
    commands: DeviceCommand[]
    // When set and still in the future, clients must not apply app blocks, schedules or system app blocks.
    // Daily limits and allowed hours still apply. Null when the device is under the normal rules.
    allowAllAppsUntil: string | null
    // When true (and forceBlockedUntil is null or still in the future), clients block the whole device immediately.
    // Once forceBlockedUntil passes, clients lift the manual block offline and follow the regular schedule again.
    forceBlocked: boolean
    forceBlockedUntil: string | null
    // Offline verification of the guardian codes shown in the dashboard. Null before pairing.
    guardianCode: DeviceGuardianCode | null
    // Live time bonus counters of the child (all devices). Null when the child has no bonuses.
    bonuses: BonusStatus | null
}

// Time bonus configuration plus the counters of the current week or month (family timezone).
export type BonusStatus = BonusConfig & {
    timeRequests: boolean
    periodStart: string
    periodEnd: string
    usedInPeriod: number
    usedToday: number
    remaining: number
    availableToday: number
}

export interface DeviceGuardianCode {
    // Base64url HMAC key, never shown to anyone.
    secret: string
    digits: number
    periodSeconds: number
    toleranceSteps: number
}

export interface DevicePairResponse {
    deviceToken: string
    state: DeviceState
}

export type AppPolicyOption = AppPolicy | "default"
