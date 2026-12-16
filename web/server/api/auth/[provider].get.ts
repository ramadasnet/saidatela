// Start the social login flow by redirecting to the provider.
import {beginOAuth} from "../../domain/auth/oauth"
import {appLockOAuthRedirect, oauthBlockedByAppLock} from "../../domain/auth/session"
import {getProviderParam} from "../../utils/provider-param"

export default defineEventHandler(async (event) => {
    const provider = getProviderParam(event)
    const block = await oauthBlockedByAppLock(event)
    if (block) {
        return sendRedirect(event, appLockOAuthRedirect(block, getQuery(event).redirect))
    }
    const url = await beginOAuth(event, provider)
    return sendRedirect(event, url)
})
