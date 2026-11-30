// Registered parents for admins. Family data (children, devices, events, the family name) leaves the server only
// while a parent of the family consents to support access; otherwise it is reduced to numbered placeholders.
import {createError, getQuery, readValidatedBody, type H3Event} from "h3"
import {z} from "zod"
import {iso, eventFromRow, userFromRow, type EventRow, type UserRow} from "../../../web/server/data/rows"
import {batch, execute, one, query, type SqlValue} from "../../../web/server/data/sql"
import {
    countPendingInvites,
    deleteLoginTokens,
    deleteMcpConnectionsForUser,
    deleteSessionsForUser,
    getFamily,
    getUser,
    listChildren,
    listDevicesByFamily,
    listMcpConnections,
    listUsersByFamily,
    updateUserPreferences
} from "../../../web/server/data/records"
import {isDeviceOnline} from "../../../web/server/domain/devices/serialize"
import {effectivePlan} from "../../../web/server/domain/family/entitlement"
import {familySupportAccess} from "../../../web/server/domain/account/preferences"
import {renewingStatuses} from "../../../web/server/domain/billing/creem"
import {defaultMeasurementSystem} from "~~/shared/measurement"
import type {ChildDocument, DeviceDocument, Doc, FamilyDocument, UserDocument} from "~~/shared/types/domain"
import type {ChildView, DeviceView, EventView, FamilyView, PlanId, UserDetail, UserList, UserListItem} from "../../shared/contracts"
import {effectivePlanSql, subscriptionSummary, supportAccessSql, userSupportAccess} from "./family"
import {audited, likeEscape, pageQuery, pageSize, recordAudit, textQuery} from "./store"

const eventLimit = 30
const byCreation = <T extends {createdAt: Date; _id: string}>(a: T, b: T) => a.createdAt.getTime() - b.createdAt.getTime() || a._id.localeCompare(b._id)

interface UserListRow extends UserRow {
    owner_user_id: string | null
    plan: PlanId | null
    creem_subscription_status: string | null
    promo_ends_at: string | null
    children: number
    devices: number
    support: number
}

/** Search parents by email, name or id, filtered by effective plan, role and support access. */
export async function listUsers(event: H3Event): Promise<UserList> {
    const now = iso(new Date())
    const {page, offset} = pageQuery(event)
    const search = textQuery(event, "search").toLowerCase()
    const params = getQuery(event)
    const where: string[] = []
    const values: SqlValue[] = []
    if (search) {
        const like = `%${likeEscape(search)}%`
        where.push(`(u.id = ? OR u.family_id = ? OR lower(u.email) LIKE ? ESCAPE '\\' OR lower(COALESCE(u.display_name, '')) LIKE ? ESCAPE '\\')`)
        values.push(search, search, like, like)
    }
    if (typeof params.plan === "string" && ["free", "plus", "max"].includes(params.plan)) {
        const plan = effectivePlanSql()
        where.push(`${plan.sql} = ?`)
        values.push(...plan.params, params.plan)
    }
    if (params.role === "owner") {
        where.push(`f.owner_user_id = u.id`)
    } else if (params.role === "member") {
        where.push(`(f.owner_user_id IS NULL OR f.owner_user_id != u.id)`)
    }
    if (params.support === "granted") {
        where.push(supportAccessSql("u.family_id"))
        values.push(now)
    }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : ""
    const from = `FROM users u LEFT JOIN families f ON f.id = u.family_id`
    const [rows, total] = await Promise.all([
        query<UserListRow>(
            `SELECT u.*, f.owner_user_id, f.plan, f.creem_subscription_status, f.promo_ends_at,
                (SELECT COUNT(*) FROM children c WHERE c.family_id = u.family_id) AS children,
                (SELECT COUNT(*) FROM devices d WHERE d.family_id = u.family_id) AS devices,
                ${supportAccessSql("u.family_id")} AS support
            ${from} ${clause} ORDER BY u.created_at DESC, u.id DESC LIMIT ? OFFSET ?`,
            [now, ...values, pageSize, offset]
        ),
        one<{total: number}>(`SELECT COUNT(*) AS total ${from} ${clause}`, values)
    ])
    const items = rows.rows.map((row): UserListItem => {
        const user = userFromRow(row)
        const plan = row.plan ? (effectivePlan({plan: row.plan, creemSubscriptionStatus: row.creem_subscription_status ?? undefined, promoEndsAt: row.promo_ends_at ? new Date(row.promo_ends_at) : undefined}) as PlanId) : "free"
        return {
            id: user._id,
            email: user.email,
            ...(user.displayName ? {displayName: user.displayName} : {}),
            ...(user.avatarUrl ? {avatarUrl: user.avatarUrl} : {}),
            familyId: user.familyId,
            role: row.owner_user_id === user._id ? "owner" : "member",
            plan,
            providers: [...new Set(user.providers.map((provider) => provider.provider))],
            children: Number(row.children),
            devices: Number(row.devices),
            supportAccess: Boolean(row.support),
            createdAt: iso(user.createdAt),
            ...(user.lastLoginAt ? {lastLoginAt: iso(user.lastLoginAt)} : {})
        }
    })
    return {items, total: total?.total ?? 0, page, pageSize}
}

/** Children as placeholders, or with their details when the family consents. */
function childViews(children: Doc<ChildDocument>[], devices: Doc<DeviceDocument>[], consent: boolean): ChildView[] {
    return children.map((child, index) => ({
        id: child._id,
        label: consent ? child.name : `Child ${index + 1}`,
        redacted: !consent,
        ...(consent ? {age: child.age ?? null, color: child.color} : {}),
        devices: devices.filter((device) => device.childId === child._id).length
    }))
}

/** Devices with their technical state; names, presence and location only when the family consents. */
function deviceViews(devices: Doc<DeviceDocument>[], labels: Map<string, string>, consent: boolean, now: Date): DeviceView[] {
    return devices.map((device, index) => ({
        id: device._id,
        label: consent ? device.name : `Device ${index + 1}`,
        redacted: !consent,
        childId: device.childId,
        childLabel: labels.get(device.childId) ?? "Unknown child",
        platform: device.platform,
        ...(device.model ? {model: device.model} : {}),
        ...(device.osVersion ? {osVersion: device.osVersion} : {}),
        ...(device.appVersion ? {appVersion: device.appVersion} : {}),
        status: device.status,
        online: isDeviceOnline(device, now),
        protectionActive: device.protection.active,
        pushReady: Boolean(device.pushToken),
        ...(device.pairedAt ? {pairedAt: iso(device.pairedAt)} : {}),
        ...(consent
            ? {
                  ...(device.lastSeenAt ? {lastSeenAt: iso(device.lastSeenAt)} : {}),
                  ...(device.lastLocation?.address ? {lastLocationAddress: device.lastLocation.address} : {}),
                  ...(device.lastLocation ? {lastLocationAt: iso(device.lastLocation.at)} : {}),
                  installedApps: device.apps.length
              }
            : {})
    }))
}

/** Everything an admin may see about a family, redacted unless a parent consents. */
async function familyView(family: Doc<FamilyDocument>, members: Doc<UserDocument>[], now: Date): Promise<FamilyView> {
    const supportAccess = familySupportAccess(members, now)
    const consent = supportAccess !== null
    const [children, devices, pendingInvites] = await Promise.all([listChildren(family._id), listDevicesByFamily(family._id), countPendingInvites(family._id, now)])
    children.sort(byCreation)
    devices.sort(byCreation)
    const childLabels = new Map(childViews(children, devices, consent).map((child) => [child.id, child.label]))
    const deviceList = deviceViews(devices, childLabels, consent, now)
    let events: EventView[] = []
    if (consent) {
        const deviceLabels = new Map(deviceList.map((device) => [device.id, device.label]))
        const rows = await query<EventRow>(`SELECT * FROM events WHERE family_id = ? ORDER BY at DESC LIMIT ?`, [family._id, eventLimit])
        events = rows.rows.map(eventFromRow).map((entry) => ({
            id: entry._id,
            type: entry.type,
            childLabel: childLabels.get(entry.childId) ?? "Unknown child",
            ...(entry.deviceId ? {deviceLabel: deviceLabels.get(entry.deviceId) ?? "Removed device"} : {}),
            at: iso(entry.at)
        }))
    }
    return {
        id: family._id,
        name: consent ? family.name : null,
        timezone: family.timezone,
        createdAt: iso(family.createdAt),
        supportAccess,
        members: members.map((member) => ({
            id: member._id,
            email: member.email,
            ...(member.displayName ? {displayName: member.displayName} : {}),
            role: member._id === family.ownerUserId ? "owner" : "member",
            ...(member.lastLoginAt ? {lastLoginAt: iso(member.lastLoginAt)} : {})
        })),
        pendingInvites,
        children: childViews(children, devices, consent),
        devices: deviceList,
        events
    }
}

async function loadUser(id: string): Promise<{user: Doc<UserDocument>; family: Doc<FamilyDocument>}> {
    const user = await getUser(id)
    const family = user ? await getFamily(user.familyId) : null
    if (!user || !family) {
        throw createError({statusCode: 404, statusMessage: "User not found"})
    }
    return {user, family}
}

/**
 * One parent with their family. Viewing consented family data is written to the audit log.
 * @param event Request of the signed-in admin (for the audit entry).
 * @param id User id.
 * @param audit Whether to record a consented view (mutations re-read the user without a new entry).
 */
export async function getUserDetail(event: H3Event, id: string, audit = true): Promise<UserDetail> {
    const now = new Date()
    const {user, family} = await loadUser(id)
    const [members, sessions, connections] = await Promise.all([
        listUsersByFamily(family._id),
        one<{total: number}>(`SELECT COUNT(*) AS total FROM sessions WHERE user_id = ? AND expires_at > ?`, [user._id, iso(now)]),
        listMcpConnections(user._id, now)
    ])
    const owner = members.find((member) => member._id === family.ownerUserId) ?? null
    const view = await familyView(family, members, now)
    if (audit && view.supportAccess) {
        await recordAudit(event, "family.view", family._id, {userId: user._id, grantedBy: view.supportAccess.grantedByUserId})
    }
    return {
        user: {
            id: user._id,
            email: user.email,
            ...(user.displayName ? {displayName: user.displayName} : {}),
            ...(user.avatarUrl ? {avatarUrl: user.avatarUrl} : {}),
            providers: [...new Set(user.providers.map((provider) => provider.provider))],
            ...(user.preferences?.locale ? {locale: user.preferences.locale} : {}),
            measurementSystem: user.preferences?.measurementSystem ?? defaultMeasurementSystem,
            createdAt: iso(user.createdAt),
            updatedAt: iso(user.updatedAt),
            ...(user.lastLoginAt ? {lastLoginAt: iso(user.lastLoginAt)} : {}),
            supportAccess: userSupportAccess(user, now)
        },
        role: user._id === family.ownerUserId ? "owner" : "member",
        activeSessions: sessions?.total ?? 0,
        mcpConnections: connections.map((connection) => ({
            id: connection._id,
            clientName: connection.clientName,
            createdAt: iso(connection.createdAt),
            ...(connection.lastUsedAt ? {lastUsedAt: iso(connection.lastUsedAt)} : {})
        })),
        family: view,
        subscription: subscriptionSummary(family, owner, now)
    }
}

/** Sign the parent out of the dashboard everywhere. */
export async function revokeUserSessions(event: H3Event, id: string): Promise<UserDetail> {
    const {user} = await loadUser(id)
    await audited(event, "user.sessions.revoke", user._id, undefined, () => deleteSessionsForUser(user._id))
    return getUserDetail(event, id, false)
}

/** Revoke every MCP client connection the parent approved. */
export async function revokeUserMcpConnections(event: H3Event, id: string): Promise<UserDetail> {
    const {user} = await loadUser(id)
    await audited(event, "user.mcp.revoke", user._id, undefined, () => deleteMcpConnectionsForUser(user._id))
    return getUserDetail(event, id, false)
}

/** End the parent's support access consent (admins can only end it, never grant it). */
export async function endUserSupportAccess(event: H3Event, id: string): Promise<UserDetail> {
    const {user} = await loadUser(id)
    await audited(event, "user.supportAccess.end", user._id, undefined, () => updateUserPreferences(user._id, {supportAccessGrantedAt: null, supportAccessExpiresAt: null}, new Date()))
    return getUserDetail(event, id, false)
}

const deleteSchema = z.object({confirmEmail: z.string().trim().toLowerCase()})

// Rows that belong to one family. Child data first, the family row last.
const familyTables = ["device_commands", "app_usage", "usage_days", "bonus_uses", "time_requests", "events", "notifications", "ai_recommendations", "devices", "children", "family_invites"]

/**
 * Delete a parent account. A linked parent is removed alone; an owner takes the whole family with them,
 * which requires no other parents and no subscription that still renews.
 */
export async function deleteUserAccount(event: H3Event, id: string): Promise<{ok: true}> {
    const {confirmEmail} = await readValidatedBody(event, deleteSchema.parse)
    const {user, family} = await loadUser(id)
    if (confirmEmail !== user.email.toLowerCase()) {
        throw createError({statusCode: 400, statusMessage: "The confirmation email does not match this account"})
    }
    const owner = family.ownerUserId === user._id
    if (owner) {
        const members = await listUsersByFamily(family._id)
        if (members.some((member) => member._id !== user._id)) {
            throw createError({statusCode: 409, statusMessage: "Remove the other parents from this family first, or delete their accounts"})
        }
        if (renewingStatuses.has(family.creemSubscriptionStatus ?? "")) {
            throw createError({statusCode: 409, statusMessage: "Cancel the renewing subscription first"})
        }
    }
    // Ids only: the audit log must not keep the personal data being erased.
    await audited(event, owner ? "family.delete" : "user.delete", user._id, {familyId: family._id, role: owner ? "owner" : "member"}, async () => {
        await deleteMcpConnectionsForUser(user._id)
        await deleteSessionsForUser(user._id)
        await deleteLoginTokens(user.email)
        await execute(`DELETE FROM oauth_authorizations WHERE user_id = ?`, [user._id])
        if (owner) {
            await batch([...familyTables.map((table) => ({sql: `DELETE FROM ${table} WHERE family_id = ?`, params: [family._id]})), {sql: `DELETE FROM families WHERE id = ?`, params: [family._id]}])
        }
        await execute(`DELETE FROM users WHERE id = ?`, [user._id])
    })
    return {ok: true}
}
