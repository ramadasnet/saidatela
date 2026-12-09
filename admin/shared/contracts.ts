// JSON contract between the admin server (server/api) and the admin pages. Dates are ISO-8601 strings.
// Family data (children, devices, events, the family name) is only included when a parent of the family
// granted support access; otherwise children and devices are numbered labels ("Child 1", "Device 1").

export type PlanId = "free" | "plus" | "max"
export type Platform = "android" | "ios" | "windows" | "macos"

export interface AdminIdentity {
    email: string
    name: string
}

// GET /api/session (public): the signed-in admin, or null.
export interface SessionResponse {
    admin: AdminIdentity | null
}

export interface Page<T> {
    items: T[]
    total: number
    page: number
    pageSize: number
}

// ---- Users ----

// GET /api/users?page=&search=&plan=&support=granted&role=owner|member
export interface UserListItem {
    id: string
    email: string
    displayName?: string
    avatarUrl?: string
    familyId: string
    role: "owner" | "member"
    // Effective plan of the family (paid plan raised by a running promo).
    plan: PlanId
    providers: string[]
    children: number
    devices: number
    // A parent of this family currently allows support to view the family data.
    supportAccess: boolean
    // The app store review family (settings review.familyId): shared by store reviewers, never billed.
    review: boolean
    createdAt: string
    lastLoginAt?: string
}
export type UserList = Page<UserListItem>

export interface SupportAccess {
    grantedByUserId: string
    grantedByEmail: string
    grantedAt: string
    expiresAt: string
}

export interface ChildView {
    id: string
    // "Child 1" without consent, the child's name with consent.
    label: string
    redacted: boolean
    // Present only with consent.
    age?: number | null
    color?: string
    devices: number
}

export interface DeviceView {
    id: string
    // "Device 1" without consent, the device name with consent.
    label: string
    redacted: boolean
    childId: string
    childLabel: string
    platform: Platform
    model?: string
    osVersion?: string
    appVersion?: string
    status: "pending" | "active"
    online: boolean
    protectionActive: boolean
    pushReady: boolean
    pairedAt?: string
    // Present only with consent.
    lastSeenAt?: string
    lastLocationAddress?: string
    lastLocationAt?: string
    installedApps?: number
}

// Present only with consent: the latest timeline entries of the family.
export interface EventView {
    id: string
    type: string
    childLabel: string
    deviceLabel?: string
    at: string
}

export interface FamilyMember {
    id: string
    email: string
    displayName?: string
    role: "owner" | "member"
    lastLoginAt?: string
}

export interface FamilyView {
    id: string
    // Null without consent.
    name: string | null
    timezone: string
    createdAt: string
    supportAccess: SupportAccess | null
    members: FamilyMember[]
    // Invite emails belong to third parties, so only the count is shown.
    pendingInvites: number
    children: ChildView[]
    devices: DeviceView[]
    events: EventView[]
}

export interface McpConnectionView {
    id: string
    clientName: string
    createdAt: string
    lastUsedAt?: string
}

// GET /api/users/:id, and the answer of every user mutation except DELETE.
export interface UserDetail {
    user: {
        id: string
        email: string
        displayName?: string
        avatarUrl?: string
        providers: string[]
        locale?: string
        measurementSystem: "metric" | "imperial"
        createdAt: string
        updatedAt: string
        lastLoginAt?: string
        // This user's own consent (the family view shows whichever member granted it).
        supportAccess: SupportAccess | null
    }
    role: "owner" | "member"
    activeSessions: number
    mcpConnections: McpConnectionView[]
    family: FamilyView
    subscription: SubscriptionSummary
}

// DELETE /api/users/:id/sessions          signs the user out everywhere
// DELETE /api/users/:id/mcp-connections   revokes every MCP connection of the user
// DELETE /api/users/:id/support-access    ends this user's support access consent
// DELETE /api/users/:id  body UserDeleteRequest → {ok: true}. Owners must have no other parents in the family and no
//   renewing subscription (409 otherwise). Deleting an owner deletes the family with all its children and devices.
export interface UserDeleteRequest {
    // Must equal the user's email, typed by the admin to confirm.
    confirmEmail: string
}

// ---- Subscriptions ----

export interface SubscriptionSummary {
    familyId: string
    owner: {id: string; email: string; displayName?: string}
    // Stored plan (from Stripe) and the effective one (raised by a running promo).
    plan: PlanId
    effectivePlan: PlanId
    status: string | null
    customerId?: string
    subscriptionId?: string
    productId?: string
    periodEnd?: string
    promoEndsAt?: string
    promoActive: boolean
    // The app store review family (settings review.familyId): its plan is complimentary, never billed.
    review: boolean
    // Yearly price of the paid plan while its subscription is active, otherwise 0 (always 0 for the review family).
    yearlyEur: number
    // Renewing subscription that can be cancelled at the period end / scheduled cancellation that can be undone.
    canCancel: boolean
    canReactivate: boolean
    createdAt: string
    updatedAt: string
}

// GET /api/subscriptions?page=&search=&status=&plan=
//   status: "paying" (active subscription) | "scheduled_cancel" | "past_due" | "ended" (canceled, incomplete_expired, unpaid, paused) | "promo" | "none" (never subscribed)
//   plan: effective plan
export type SubscriptionList = Page<SubscriptionSummary>

// Live subscription details fetched from Stripe; null when the family has no subscription or Stripe is not configured.
export interface StripeSubscriptionView {
    id: string
    status: string
    productId?: string
    productName?: string
    amountCents?: number
    currency?: string
    currentPeriodStart?: string
    currentPeriodEnd?: string
    canceledAt?: string
    createdAt?: string
}

// GET /api/subscriptions/:familyId and every subscription mutation.
export interface SubscriptionDetail {
    subscription: SubscriptionSummary
    stripe: StripeSubscriptionView | null
    // Set when Stripe could not be reached; the stored state is still shown.
    stripeError?: string
    billingConfigured: boolean
    promoPlan: PlanId
}

// POST /api/subscriptions/:familyId/sync        re-applies the live Stripe subscription to the family
// POST /api/subscriptions/:familyId/cancel      cancels at the end of the paid period
// POST /api/subscriptions/:familyId/reactivate  undoes a scheduled cancellation
// PATCH /api/subscriptions/:familyId/promo      body PromoUpdate: grants, extends or ends the complimentary promo plan
export interface PromoUpdate {
    // ISO instant in the future, or null to end the promo now.
    endsAt: string | null
}

// ---- Settings (Infisical) ----

export type SettingType = "string" | "text" | "number" | "boolean" | "list" | "select" | "url" | "email" | "datetime"

export interface SettingField {
    // Dotted settings path, e.g. "stripe.secretKey"; the Infisical secret is `env` (e.g. "stripe_secretKey").
    key: string
    env: string
    label: string
    hint?: string
    type: SettingType
    options?: string[]
    secret: boolean
    // Effective value as text (lists comma-separated). Always null for secrets.
    value: string | null
    configured: boolean
    // Where the effective value comes from: Infisical, the deployment environment, or the settings files.
    source: "infisical" | "environment" | "default"
    // Stored in Infisical with a value the schema rejects; the web app will not start until it is fixed.
    invalid?: string
}

export interface SettingGroup {
    id: string
    label: string
    description: string
    fields: SettingField[]
}

// GET /api/settings
export interface SettingsResponse {
    // False when the admin has no Infisical connection; fields are then read-only.
    available: boolean
    environment: string
    secretPath: string
    // Opaque fingerprint of the stored values, sent back on PATCH to detect concurrent edits (409 when stale).
    revision: string | null
    groups: SettingGroup[]
}

// PATCH /api/settings → SettingsUpdateResponse. Secrets are removed in Infisical itself. Validation failures answer 400 with data.fields: Record<key, message>.
export interface SettingsUpdate {
    revision: string | null
    changes: Record<string, string>
}

export interface SettingsUpdateResponse extends SettingsResponse {
    restartRequired: true
}

// ---- Apps (child apps per platform) ----

export interface AppVersionCount {
    version: string
    devices: number
    latest: boolean
}

export interface PlatformView {
    platform: Platform
    // Settings key of the download link, editable through PATCH /api/settings.
    downloadKey: string
    downloadUrl: string
    devices: {total: number; active: number; pending: number; online: number; unprotected: number; pushReady: number}
    appVersions: AppVersionCount[]
    osVersions: {version: string; devices: number}[]
    models: {model: string; devices: number}[]
    lastPairedAt?: string
}

// GET /api/apps
export interface AppsResponse {
    platforms: PlatformView[]
    push: {configured: boolean; projectId: string}
    offlineAfterMinutes: number
    measuredAt: string
}

// ---- Dashboard ----

export interface AuditEntry {
    id: string
    actor: string
    action: string
    target: string
    status: "pending" | "succeeded" | "failed"
    details?: unknown
    createdAt: string
    finishedAt?: string
}

// GET /api/audit?page=&actor=&action=
export type AuditList = Page<AuditEntry>

// GET /api/stats
export interface Stats {
    users: {total: number; new24h: number; new7d: number; new30d: number; active7d: number; active30d: number; supportAccess: number}
    families: {total: number; byPlan: Record<PlanId, number>; promo: number}
    subscriptions: {paying: number; plus: number; max: number; scheduledCancel: number; pastDue: number; ended: number; arrEur: number}
    children: number
    devices: {total: number; active: number; pending: number; online: number; unprotected: number; byPlatform: Record<Platform, number>}
    mcpConnections: number
    pendingTimeRequests: number
    // One entry per UTC day for the last 30 days, oldest first.
    signups: {date: string; users: number; devices: number}[]
    audit: AuditEntry[]
    measuredAt: string
}
