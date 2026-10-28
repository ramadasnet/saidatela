// Gate every MCP request on the parent session, the account preference and the plan entitlement.
import type {H3Event} from "h3"
import {requireSession, type AuthContext} from "../auth/session"

// Require a parent session that may call MCP, and reject the request when MCP is off or the plan
// does not include it. An assistant session presented then is revoked. A dashboard session is left in place.
export async function requireMcp(event: H3Event): Promise<AuthContext> {
    try {
        return await requireSession(event, "mcp")
    } catch (error: unknown) {
        if (error && typeof error === "object" && "statusCode" in error && error.statusCode === 401) {
            setHeader(event, "WWW-Authenticate", 'Bearer realm="saidatela"')
        }
        throw error
    }
}
