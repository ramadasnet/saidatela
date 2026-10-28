// Add browser security headers and reject cross-site state mutations from the dashboard.
import {getSettings} from "../utils/settings"

const mutationMethods = new Set(["POST", "PUT", "PATCH", "DELETE"])
// Device API, webhooks and jobs are called by non-browser clients and are authenticated by other means.
// Sign in with Apple posts its callback from appleid.apple.com; the handler only redirects to the login flow.
const externalRoutes = ["/api/device/", "/api/webhooks/", "/api/mcp", "/api/jobs", "/api/auth/apple/callback"]

// Protect browser-originated mutations while allowing signed external callbacks.
export default defineEventHandler((event) => {
    const settings = getSettings()
    const path = getRequestURL(event).pathname
    const supportFrame = settings.app.chatlabEmbedUrl ? new URL(settings.app.chatlabEmbedUrl).origin : ""
    setResponseHeaders(event, {
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": `frame-ancestors 'none'; frame-src 'self' ${supportFrame} https://js.stripe.com https://checkout.stripe.com`
    })
    if (!mutationMethods.has(event.method) || externalRoutes.some((prefix) => path.startsWith(prefix))) {
        return
    }
    if (!settings.security.checkOrigin) {
        return
    }
    const fetchSite = getHeader(event, "sec-fetch-site")
    const origin = getHeader(event, "origin")
    if (fetchSite === "cross-site" || (origin && origin !== settings.app.url)) {
        throw createError({statusCode: 403, statusMessage: "Cross-site mutation rejected"})
    }
})
