// Add browser security headers, answer CORS for non-browser MCP/OAuth clients, and reject
// cross-site state mutations from the dashboard.
import {handleCors} from "h3"
import {getSettings} from "../utils/settings"

const mutationMethods = new Set(["POST", "PUT", "PATCH", "DELETE"])
// Device API, webhooks and jobs are called by non-browser clients and are authenticated by other means.
// Apple posts its login callback cross-site; the single use OAuth state authenticates it. The OAuth
// token and revoke endpoints authenticate their callers themselves, and registration is open but
// rate limited. /api/oauth/requests stays Origin checked.
const externalRoutes = ["/api/device/", "/api/webhooks/", "/api/mcp", "/api/jobs", "/api/auth/apple/callback", "/api/oauth/register", "/api/oauth/token", "/api/oauth/revoke"]

// Routes MCP and OAuth clients may call from any origin (browser based and native apps alike).
const corsRoutes = ["/.well-known/oauth-protected-resource", "/.well-known/oauth-authorization-server", "/api/oauth/register", "/api/oauth/token", "/api/oauth/revoke", "/api/mcp"]

const onRoute = (path: string, routes: string[]) => routes.some((route) => path.startsWith(route))

// Protect browser-originated mutations while allowing signed external callbacks.
export default defineEventHandler((event) => {
    const settings = getSettings()
    const path = getRequestURL(event).pathname
    const supportFrame = settings.app.support.ragpulse.projectId ? settings.app.support.ragpulse.url : ""
    setResponseHeaders(event, {
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": `frame-ancestors 'none'; frame-src 'self' https://buy.paddle.com https://sandbox-buy.paddle.com ${supportFrame}`
    })
    if (
        onRoute(path, corsRoutes) &&
        handleCors(event, {
            origin: "*",
            methods: ["GET", "POST", "DELETE", "OPTIONS"],
            allowHeaders: ["Authorization", "Content-Type", "Mcp-Protocol-Version", "Mcp-Session-Id"],
            exposeHeaders: ["WWW-Authenticate", "Mcp-Session-Id"],
            preflight: {statusCode: 204}
        })
    ) {
        return
    }
    if (!mutationMethods.has(event.method) || onRoute(path, externalRoutes)) {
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
