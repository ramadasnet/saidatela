// Complete the provider OAuth callback and redirect to the dashboard.
import {z} from "zod"
import {finishOAuth} from "../../../domain/auth/oauth"
import logger from "../../../utils/logger"
import {getProviderParam} from "../../../utils/provider-param"

const callbackSchema = z.object({
    code: z.string().min(1),
    state: z.string().min(1)
})

// Validate callback parameters before consuming the OAuth transaction; errors land on the login page.
export default defineEventHandler(async (event) => {
    const provider = getProviderParam(event)
    const query = getQuery(event)
    if (typeof query.error === "string") {
        logger.warn("OAuth.callback", provider, `Provider error ${query.error}`)
        return sendRedirect(event, `/login?error=${encodeURIComponent("Login was cancelled or denied")}`)
    }
    try {
        const params = callbackSchema.parse(query)
        const redirect = await finishOAuth(event, provider, params.code, params.state)
        return sendRedirect(event, redirect)
    } catch (error) {
        const message = error && typeof error === "object" && "statusMessage" in error ? String(error.statusMessage) : "Login failed"
        logger.warn("OAuth.callback", provider, message)
        return sendRedirect(event, `/login?error=${encodeURIComponent(message)}`)
    }
})
