// Dynamic Client Registration (RFC 7591) for MCP clients.
import {OAuthError, registerClient} from "../../domain/mcp/oauth"
import {enforceRateLimit} from "../../utils/rate-limit"
import {getSettings} from "../../utils/settings"

export default defineEventHandler(async (event) => {
    enforceRateLimit(event, getSettings().rateLimit.oauthClient, "oauthClient")
    setResponseHeaders(event, {"Cache-Control": "no-store", Pragma: "no-cache"})
    const body = await readBody(event).catch(() => null)
    try {
        const registration = await registerClient(body)
        setResponseStatus(event, 201)
        return registration
    } catch (error) {
        if (error instanceof OAuthError) {
            setResponseStatus(event, error.status)
            return {error: error.oauthError, error_description: error.message}
        }
        throw error
    }
})
