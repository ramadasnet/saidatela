// Receive Sign in with Apple's form_post callback and complete the login started by GET /api/auth/apple.
import {z} from "zod"
import {finishOAuth} from "../../../domain/auth/oauth"
import logger from "../../../utils/logger"
import {getProviderParam} from "../../../utils/provider-param"

const formSchema = z.object({
    state: z.string().min(1),
    code: z.string().min(1).optional(),
    error: z.string().max(200).optional(),
    user: z.string().max(4096).optional()
})

const appleUserSchema = z.object({
    name: z.object({firstName: z.string().optional(), lastName: z.string().optional()}).optional()
})

// Read the name Apple sends as JSON on the first authorization only.
function postedName(user?: string): string {
    if (!user) {
        return ""
    }
    try {
        const name = appleUserSchema.parse(JSON.parse(user)).name
        return [name?.firstName, name?.lastName].filter(Boolean).join(" ")
    } catch {
        return ""
    }
}

// Apple posts the authorization result instead of redirecting; errors land on the login page like the GET callback.
export default defineEventHandler(async (event) => {
    const provider = getProviderParam(event)
    if (provider !== "apple") {
        throw createError({statusCode: 405, statusMessage: "Method not allowed"})
    }
    const form = formSchema.safeParse(await readBody(event))
    if (!form.success || !form.data.code) {
        logger.warn("OAuth.callback", provider, form.success ? `Authorization ended: ${form.data.error || "no code"}` : "Invalid callback form")
        return sendRedirect(event, `/login?error=${encodeURIComponent("Login was cancelled or denied")}`, 303)
    }
    try {
        const redirect = await finishOAuth(event, provider, form.data.code, form.data.state, postedName(form.data.user))
        return sendRedirect(event, redirect, 303)
    } catch (error) {
        const message = error && typeof error === "object" && "statusMessage" in error ? String(error.statusMessage) : "Login failed"
        logger.warn("OAuth.callback", provider, message)
        return sendRedirect(event, `/login?error=${encodeURIComponent(message)}`, 303)
    }
})
