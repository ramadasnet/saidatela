// Read and update the signed-in parent's account preferences.
import type {AccountSummary, McpConnectionSummary} from "~~/shared/types/api"
import type {FamilyDocument, McpConnectionDocument, UserDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import type {Locale} from "~~/shared/i18n"
import {setUserLocale} from "../../data/records"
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
        locale: user.preferences?.locale
    }
}

// Persist the parent's language and return the updated user.
export async function setLocale(user: Doc<UserDocument>, locale: Locale): Promise<Doc<UserDocument>> {
    const now = new Date()
    if (user.preferences?.locale !== locale) {
        await setUserLocale(user._id, locale, now)
        logger.info("Account.preferences", `User ${user._id}`, `Language ${locale}`)
    }
    return {...user, preferences: {...user.preferences, locale}, updatedAt: now}
}
