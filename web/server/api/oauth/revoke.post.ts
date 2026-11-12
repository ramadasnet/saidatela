// Token revocation (RFC 7009): the client deletes the connection behind a presented token.
// Unknown tokens also answer 200.
import {OAuthError, parseTokenParams, revokeToken} from "../../domain/mcp/oauth"

export default defineEventHandler(async (event) => {
    const body = await readRawBody(event)
    try {
        const params = parseTokenParams(body)
        await revokeToken(params, getHeader(event, "authorization"))
        return {}
    } catch (error) {
        if (error instanceof OAuthError) {
            setResponseStatus(event, error.status)
            if (error.status === 401) {
                setResponseHeader(event, "WWW-Authenticate", 'Basic realm="oauth"')
            }
            return {error: error.oauthError, error_description: error.message}
        }
        throw error
    }
})
