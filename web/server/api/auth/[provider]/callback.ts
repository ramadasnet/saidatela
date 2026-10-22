// Complete the provider OAuth callback and redirect to the dashboard.
// Google and Microsoft return with a GET query; Apple posts a form (`response_mode=form_post`).
import {z} from "zod"
import {finishOAuth} from "../../../domain/auth/oauth"
import logger from "../../../utils/logger"
import {getProviderParam} from "../../../utils/provider-param"

const callbackSchema = z.object({
    code: z.string().min(1),
    state: z.string().min(1),
    // Apple only: JSON with the user's name, sent on the first authorization.
    user: z.string().max(4096).optional()
})

// Read the name from Apple's `user` form field, ignoring anything malformed.
function postedName(user: string | undefined): string | undefined {
    try {
        const name = (JSON.parse(user ?? "{}") as {name?: {firstName?: unknown; lastName?: unknown}}).name
        const full = [name?.firstName, name?.lastName].filter((part) => typeof part === "string" && part.trim()).join(" ")
        return full.trim().slice(0, 200) || undefined
    } catch {
        return undefined
    }
}

// Validate callback parameters before consuming the OAuth transaction; errors land on the login page.
export default defineEventHandler(async (event) => {
    const provider = getProviderParam(event)
    assertMethod(event, provider === "apple" ? "POST" : "GET")
    const params = event.method === "POST" ? await readBody<Record<string, unknown>>(event) : getQuery(event)
    // 303 turns Apple's POST into a GET of the next page.
    const status = event.method === "POST" ? 303 : 302
    if (typeof params?.error === "string") {
        logger.warn("OAuth.callback", provider, `Provider error ${params.error}`)
        return sendRedirect(event, `/login?error=${encodeURIComponent("Login was cancelled or denied")}`, status)
    }
    try {
        const parsed = callbackSchema.parse(params)
        const redirect = await finishOAuth(event, provider, parsed.code, parsed.state, postedName(parsed.user))
        return sendRedirect(event, redirect, status)
    } catch (error) {
        const message = error && typeof error === "object" && "statusMessage" in error ? String(error.statusMessage) : "Login failed"
        logger.warn("OAuth.callback", provider, message)
        return sendRedirect(event, `/login?error=${encodeURIComponent(message)}`, status)
    }
})
