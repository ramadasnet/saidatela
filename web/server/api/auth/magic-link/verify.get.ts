// Exchange a magic link token for a session and redirect to the dashboard.
import {verifyMagicLink} from "../../../domain/auth/magic-link"

export default defineEventHandler(async (event) => {
    const token = getQuery(event).token
    if (typeof token !== "string" || !token) {
        return sendRedirect(event, `/login?error=${encodeURIComponent("Missing login token")}`)
    }
    try {
        return sendRedirect(event, await verifyMagicLink(event, token))
    } catch (error) {
        const message = error && typeof error === "object" && "statusMessage" in error ? String(error.statusMessage) : "Login failed"
        return sendRedirect(event, `/login?error=${encodeURIComponent(message)}`)
    }
})
