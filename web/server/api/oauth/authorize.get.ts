// OAuth authorization endpoint. Valid requests land on the consent page; errors either go back to
// the client's redirect URI or, when the client cannot be trusted, to the local error card.
import {startAuthorization} from "../../domain/mcp/oauth"
import {enforceRateLimit} from "../../utils/rate-limit"
import {getSettings} from "../../utils/settings"

export default defineEventHandler(async (event) => {
    const settings = getSettings()
    enforceRateLimit(event, settings.rateLimit.oauthClient, "oauthAuthorize")
    const ip = (settings.rateLimit.trustProxy ? getRequestIP(event, {xForwardedFor: true}) : getRequestIP(event)) || undefined
    const result = await startAuthorization(getQuery(event), ip)
    if (result.kind === "consent") {
        return sendRedirect(event, `/authorize?request=${result.requestToken}`)
    }
    if (result.kind === "redirect") {
        return sendRedirect(event, result.url)
    }
    return sendRedirect(event, `/authorize?error=${encodeURIComponent(result.message)}`)
})
