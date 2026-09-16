// Start the social login flow by redirecting to the provider.
import {beginOAuth} from "../../domain/auth/oauth"
import {getProviderParam} from "../../utils/provider-param"

export default defineEventHandler(async (event) => {
    const url = await beginOAuth(event, getProviderParam(event))
    return sendRedirect(event, url)
})
