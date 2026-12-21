// Read and update the signed-in parent's account preferences.
import type {AccountSummary, McpConnectionSummary} from "~~/shared/types/api"
import {defaultMeasurementSystem} from "~~/shared/measurement"
import {defaultNotificationLevel, type Doc, type FamilyDocument, type McpConnectionDocument, type UserDocument, type UserPreferences} from "~~/shared/types/domain"
import {listUsersByFamily, updateFamilySupportConsent, updateUserPreferences} from "../../data/records"
import {getSettings, isBillingConfigured} from "../../utils/settings"
import {localizedError} from "../../utils/i18n"
import logger from "../../utils/logger"
import {planLimits} from "../family/entitlement"

// Public account payload, including the MCP endpoint the parent can give an MCP client and the
// connections approved on the consent page.
export async function serializeAccount(user: Doc<UserDocument>, family: Doc<FamilyDocument>, connections: (Doc<McpConnectionDocument> & {clientHost: string})[]): Promise<AccountSummary> {
    const mcpConnections: McpConnectionSummary[] = connections.map((connection) => ({
        id: connection._id,
        clientName: connection.clientName,
        clientHost: connection.clientHost,
        createdAt: connection.createdAt.toISOString(),
        ...(connection.lastUsedAt ? {lastUsedAt: connection.lastUsedAt.toISOString()} : {})
    }))
    const supportAccess = familySupportAccess(await listUsersByFamily(family._id))
    return {
        id: user._id,
        familyId: family._id,
        email: user.email,
        displayName: user.displayName,
        mcpAvailable: planLimits(family).mcp,
        billingConfigured: isBillingConfigured(),
        mcpEndpoint: `${getSettings().app.url}/api/mcp`,
        mcpConnections,
        locale: user.preferences?.locale,
        measurementSystem: user.preferences?.measurementSystem ?? defaultMeasurementSystem,
        notificationLevel: user.preferences?.notificationLevel ?? defaultNotificationLevel,
        supportAccess: supportAccess ? {grantedAt: supportAccess.grantedAt, expiresAt: supportAccess.expiresAt} : null,
        supportAccessDays: getSettings().admin.supportAccess.days
    }
}

/**
 * When the parent's consent for support to view the family data ends.
 * @param preferences Stored account preferences.
 * @param now Instant to evaluate the consent at.
 * @returns The expiry of an active consent, or null when there is none or it lapsed.
 */
export function supportAccessExpiresAt(preferences: UserPreferences | undefined, now = new Date()): Date | null {
    const grantedAt = preferences?.supportAccessGrantedAt ? Date.parse(preferences.supportAccessGrantedAt) : NaN
    if (!Number.isFinite(grantedAt)) {
        return null
    }
    const expiresAt = new Date(preferences?.supportAccessExpiresAt ?? "")
    return expiresAt > now ? expiresAt : null
}

// The family remains visible until its longest active consent ends.
export function familySupportAccess(members: Doc<UserDocument>[], now = new Date()) {
    const active = members.flatMap((member) => {
        const grantedAt = member.preferences?.supportAccessGrantedAt
        const expiresAt = supportAccessExpiresAt(member.preferences, now)
        return grantedAt && expiresAt ? [{grantedByUserId: member._id, grantedByEmail: member.email, grantedAt, expiresAt: expiresAt.toISOString()}] : []
    })
    return active.sort((a, b) => b.expiresAt.localeCompare(a.expiresAt))[0] ?? null
}

// Freeze the expiry at grant time; a parent can revoke every grant for their family.
export async function setSupportAccess(user: Doc<UserDocument>, familyId: string, days: number | null, now = new Date()): Promise<void> {
    if (familyId !== user.familyId || (days !== null && days !== getSettings().admin.supportAccess.days)) {
        throw localizedError(409, "server.errors.supportConsentChanged")
    }
    const expiresAt = days === null ? null : new Date(now.getTime() + days * 24 * 60 * 60 * 1000)
    if (!(await updateFamilySupportConsent(user._id, familyId, expiresAt, now))) {
        throw localizedError(409, "server.errors.supportConsentChanged")
    }
}

// Save the supplied preferences and return the updated user.
export async function setPreferences(user: Doc<UserDocument>, preferences: UserPreferences): Promise<Doc<UserDocument>> {
    const now = new Date()
    await updateUserPreferences(user._id, preferences, now)
    logger.info("Account.preferences", `User ${user._id}`, "Updated preferences")
    // Mirror json_patch: null removes the key.
    const merged: Record<string, unknown> = {...user.preferences, ...preferences}
    for (const key of Object.keys(merged)) {
        if (merged[key] === null) {
            delete merged[key]
        }
    }
    return {...user, preferences: merged as UserPreferences, updatedAt: now}
}
