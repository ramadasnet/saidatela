// Read and update the signed-in parent's account preferences.
import type {AccountSummary, McpConnectionSummary} from "~~/shared/types/api"
import {defaultMeasurementSystem} from "~~/shared/measurement"
import type {Doc, FamilyDocument, McpConnectionDocument, UserDocument, UserPreferences} from "~~/shared/types/domain"
import {updateUserPreferences} from "../../data/records"
import {getSettings, isBillingConfigured} from "../../utils/settings"
import logger from "../../utils/logger"
import {planLimits} from "../family/entitlement"

// Public account payload, including the MCP endpoint the parent can give an MCP client and the
// connections approved on the consent page.
export function serializeAccount(user: Doc<UserDocument>, family: Doc<FamilyDocument>, connections: (Doc<McpConnectionDocument> & {clientHost: string})[]): AccountSummary {
    const mcpConnections: McpConnectionSummary[] = connections.map((connection) => ({
        id: connection._id,
        clientName: connection.clientName,
        clientHost: connection.clientHost,
        createdAt: connection.createdAt.toISOString(),
        ...(connection.lastUsedAt ? {lastUsedAt: connection.lastUsedAt.toISOString()} : {})
    }))
    const expiresAt = supportAccessExpiresAt(user.preferences)
    return {
        id: user._id,
        email: user.email,
        displayName: user.displayName,
        mcpAvailable: planLimits(family).mcp,
        billingConfigured: isBillingConfigured(),
        mcpEndpoint: `${getSettings().app.url}/api/mcp`,
        mcpConnections,
        locale: user.preferences?.locale,
        measurementSystem: user.preferences?.measurementSystem ?? defaultMeasurementSystem,
        supportAccess: expiresAt ? {grantedAt: user.preferences!.supportAccessGrantedAt!, expiresAt: expiresAt.toISOString()} : null,
        supportAccessDays: getSettings().admin.supportAccessDays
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
    const expiresAt = new Date(grantedAt + getSettings().admin.supportAccessDays * 24 * 60 * 60 * 1000)
    return expiresAt > now ? expiresAt : null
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
