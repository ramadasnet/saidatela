// Security headers on every response; every /api route except the sign-in ones requires an admin session,
// and state-changing requests must come from the admin origin.
import {defineEventHandler, getRequestURL, setResponseHeaders} from "h3"
import {assertAdminOrigin, requireAdmin} from "../utils/auth"

const publicRoutes = new Set(["/api/auth/google", "/api/auth/callback", "/api/session", "/api/logout"])

export default defineEventHandler(async (event) => {
    setResponseHeaders(event, {
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
        "Content-Security-Policy":
            "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: https:; connect-src 'self'; font-src 'self' data: https://fonts.gstatic.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'"
    })
    const path = getRequestURL(event).pathname
    if (!path.startsWith("/api/")) {
        return
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(event.method)) {
        assertAdminOrigin(event)
    }
    if (!publicRoutes.has(path)) {
        event.context.admin = await requireAdmin(event)
    }
})
