// Start the social login flow by redirecting to the provider.
import {beginOAuth} from "../../domain/auth/oauth"
import {hasAppLockRecovery, normalizeRedirect} from "../../domain/auth/session"
import {tr} from "../../utils/i18n"
import {getProviderParam} from "../../utils/provider-param"

export default defineEventHandler(async (event) => {
    const provider = getProviderParam(event)
    if (hasAppLockRecovery(event)) {
        const params = new URLSearchParams({recovery: "1", redirect: normalizeRedirect(getQuery(event).redirect), error: tr("server.errors.appLockEmailOnly")})
        return sendRedirect(event, `/login?${params.toString()}`)
    }
    const url = await beginOAuth(event, provider)
    return sendRedirect(event, url)
})
