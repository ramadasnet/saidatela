// OAuth token endpoint: authorization_code exchange (PKCE) and refresh_token rotation.
import {exchangeToken, OAuthError, parseTokenParams} from "../../domain/mcp/oauth"

export default defineEventHandler(async (event) => {
    setResponseHeaders(event, {"Cache-Control": "no-store", Pragma: "no-cache"})
    const body = await readRawBody(event)
    try {
        const params = parseTokenParams(body)
        return await exchangeToken(params, getHeader(event, "authorization"))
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
