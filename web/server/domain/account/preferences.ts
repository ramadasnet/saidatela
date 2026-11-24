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
    return {
        id: user._id,
        email: user.email,
        displayName: user.displayName,
        mcpAvailable: planLimits(family).mcp,
        billingConfigured: isBillingConfigured(),
        mcpEndpoint: `${getSettings().app.url}/api/mcp`,
        mcpConnections,
        locale: user.preferences?.locale,
        measurementSystem: user.preferences?.measurementSystem ?? defaultMeasurementSystem
    }
}

// Save the supplied preferences and return the updated user.
export async function setPreferences(user: Doc<UserDocument>, preferences: UserPreferences): Promise<Doc<UserDocument>> {
    const now = new Date()
    await updateUserPreferences(user._id, preferences, now)
    logger.info("Account.preferences", `User ${user._id}`, "Updated preferences")
    return {...user, preferences: {...user.preferences, ...preferences}, updatedAt: now}
}
