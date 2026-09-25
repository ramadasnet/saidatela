// Gate every MCP request on the existing parent session and the account preference.
import type {H3Event} from "h3"
import {isMcpEnabled} from "../account/preferences"
import {requireAuth, type AuthContext} from "../auth/session"
import logger from "../../utils/logger"

// Require a signed-in parent who has turned MCP on. Disabled accounts are rejected.
export async function requireMcp(event: H3Event): Promise<AuthContext> {
    try {
        const context = await requireAuth(event)
        if (!isMcpEnabled(context.user)) {
            logger.warn("Mcp.auth", `User ${context.user._id.toHexString()}`, "MCP is disabled")
            throw createError({statusCode: 403, statusMessage: "MCP access is disabled. Enable it in account preferences."})
        }
        return context
    } catch (error: unknown) {
        if (error && typeof error === "object" && "statusCode" in error && error.statusCode === 401) {
            setHeader(event, "WWW-Authenticate", 'Bearer realm="saidatela"')
        }
        throw error
    }
}
