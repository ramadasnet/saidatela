// Token revocation (RFC 7009): the client deletes the connection behind a presented token.
// Unknown tokens also answer 200.
import {OAuthError, revokeToken, type TokenParams} from "../../domain/mcp/oauth"

export default defineEventHandler(async (event) => {
    const body = await readRawBody(event)
    const params = Object.fromEntries(new URLSearchParams(body ?? "")) as TokenParams
    try {
        await revokeToken(params, getHeader(event, "authorization"))
        return {}
    } catch (error) {
        if (error instanceof OAuthError) {
            setResponseStatus(event, error.status)
            return {error: error.oauthError, error_description: error.message}
        }
        throw error
    }
})
