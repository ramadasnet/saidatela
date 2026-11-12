// MCP resource server: authenticate bearer access tokens issued by the OAuth authorization server
// (./oauth.ts) and manage the per-user list of approved connections.
import type {H3Event} from "h3"
import type {Doc} from "~~/shared/types/domain"
import type {McpConnectionDocument} from "~~/shared/types/domain"
import {deleteMcpConnection, deleteMcpConnectionsForFamily, getFamily, getMcpConnectionByAccessHash, getUser, listMcpConnections as listMcpConnectionRows, touchMcpConnection} from "../../data/records"
import {hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {localizedError} from "../../utils/i18n"
import {planLimits} from "../family/entitlement"
import type {AuthContext} from "../auth/session"
import {issuer, mcpResource, oauthClientHost} from "./oauth"

// Throttle last_used_at writes to one update per connection and interval.
const lastUsedWriteMinutes = 5

// The RFC 6750 challenge an MCP client needs to discover the authorization server.
function bearerChallenge(error?: string): string {
    const fields = [`realm="saidatela"`, `resource_metadata="${issuer()}/.well-known/oauth-protected-resource/api/mcp"`, `scope="mcp"`]
    if (error) {
        fields.push(`error="${error}"`)
    }
    return `Bearer ${fields.join(", ")}`
}

// Resolve an MCP access token to the approving user's context: the connection must be live, for
// this resource, and the family plan must still include MCP (losing it revokes every connection).
export async function resolveMcpToken(token: string): Promise<AuthContext | null> {
    const now = new Date()
    const connection = await getMcpConnectionByAccessHash(hashSecret(token), now)
    if (!connection || connection.resource !== mcpResource()) {
        return null
    }
    const user = await getUser(connection.userId)
    if (!user) {
        return null
    }
    const family = await getFamily(user.familyId)
    if (!family || !planLimits(family).mcp) {
        if (family) {
            await revokeFamilyMcpConnections(family._id)
            logger.info("Mcp.revoke", `User ${user._id}`, "Connections revoked because the plan does not include MCP")
        }
        throw localizedError(403, "server.errors.mcpPlan")
    }
    await touchMcpConnection(connection._id, now, new Date(now.getTime() - lastUsedWriteMinutes * 60 * 1000))
    return {user, family}
}

// Require a valid MCP access token. Missing, invalid or expired tokens answer 401 with a
// WWW-Authenticate challenge pointing at the protected resource metadata.
export async function requireMcp(event: H3Event): Promise<AuthContext> {
    const match = /^Bearer\s+(\S+)$/i.exec((getHeader(event, "authorization") ?? "").trim())
    if (!match) {
        setHeader(event, "WWW-Authenticate", bearerChallenge())
        throw localizedError(401, "server.errors.authRequired")
    }
    const context = await resolveMcpToken(match[1]!)
    if (!context) {
        setHeader(event, "WWW-Authenticate", bearerChallenge("invalid_token"))
        throw localizedError(401, "server.errors.authRequired")
    }
    return context
}

// The user's live MCP connections, each with the host shown for its client.
export async function listMcpConnections(userId: string): Promise<(Doc<McpConnectionDocument> & {clientHost: string})[]> {
    const connections = await listMcpConnectionRows(userId, new Date())
    return connections.map((connection) => ({...connection, clientHost: oauthClientHost(connection.clientId, connection.redirectUris)}))
}

// Revoke one connection of the user; returns whether it existed.
export async function revokeMcpConnection(userId: string, id: string): Promise<boolean> {
    const removed = await deleteMcpConnection(id, userId)
    if (removed) {
        logger.info("Mcp.revoke", `User ${userId}`, `Connection ${id}`)
    }
    return removed === 1
}

// Revoke every MCP connection of a family whose plan no longer includes MCP.
export async function revokeFamilyMcpConnections(familyId: string): Promise<number> {
    return deleteMcpConnectionsForFamily(familyId)
}
