// Staff sign-in with Google (authorization code + PKCE, state bound to the browser) and opaque admin sessions,
// fully separate from the parents' sessions of the web app.
import {createHash} from "node:crypto"
import {createError, deleteCookie, getCookie, getHeader, getQuery, setCookie, type H3Event} from "h3"
import {generateOpaqueToken, hashSecret} from "../../../web/server/utils/codes"
import logger from "../../../web/server/utils/logger"
import {getSettings} from "../../../web/server/utils/settings"
import type {AdminIdentity} from "../../shared/contracts"
import {adminGoogleClient, adminUrl, isAllowedAdmin} from "./config"
import {consumeAdminLogin, deleteAdminSession, deleteAdminSessionsFor, findAdminSession, insertAdminLogin, insertAdminSession} from "./store"

const loginMinutes = 10
const secure = () => adminUrl().startsWith("https:")
// __Host- binds the cookie to this exact origin (HTTPS, no Domain, Path=/).
const sessionCookie = () => (secure() ? "__Host-sdt_admin" : "sdt_admin")
const browserCookie = () => (secure() ? "__Host-sdt_admin_login" : "sdt_admin_login")
const cookieOptions = () => ({httpOnly: true, secure: secure(), sameSite: "lax" as const, path: "/"})
const callbackUrl = () => `${adminUrl()}/api/auth/callback`

/** Error raised by the sign-in flow; the callback turns `code` into a /login?error= redirect. */
export class AdminLoginError extends Error {
    constructor(
        readonly code: "denied" | "expired" | "unconfigured" | "failed",
        message: string
    ) {
        super(message)
    }
}

/** Whether Google sign-in and at least one allow-listed admin are configured. */
export function isAdminLoginConfigured(): boolean {
    const client = adminGoogleClient()
    return Boolean(client.clientId && client.clientSecret && getSettings().admin.allowedEmails.length)
}

/** The signed-in admin, or 401. The allow list is checked on every request, so removing an address revokes access at once. */
export async function requireAdmin(event: H3Event): Promise<AdminIdentity> {
    const token = getCookie(event, sessionCookie())
    const session = token ? await findAdminSession(hashSecret(token)) : null
    if (!session) {
        throw createError({statusCode: 401, statusMessage: "Admin sign-in required"})
    }
    if (!isAllowedAdmin(session.email, true)) {
        await deleteAdminSessionsFor(session.email)
        throw createError({statusCode: 401, statusMessage: "Admin sign-in required"})
    }
    return session
}

/** State-changing requests must come from the admin origin itself. */
export function assertAdminOrigin(event: H3Event): void {
    const origin = getHeader(event, "origin")
    const expected = adminUrl()
    // An unresolved admin origin must never match (an empty Origin header would otherwise pass).
    if (getHeader(event, "sec-fetch-site") === "cross-site" || !expected || origin !== expected) {
        throw createError({statusCode: 403, statusMessage: "Invalid admin request origin"})
    }
}

/** Start the Google authorization code flow and return the authorization URL. */
export async function beginAdminLogin(event: H3Event): Promise<string> {
    if (!isAdminLoginConfigured()) {
        throw new AdminLoginError("unconfigured", "Admin Google sign-in is not configured")
    }
    // Google needs an absolute redirect_uri; without admin.url (apex app.url) there is none to send.
    if (!adminUrl()) {
        throw new AdminLoginError("unconfigured", "Admin URL is not configured (set admin.url)")
    }
    const state = generateOpaqueToken(32)
    const browser = generateOpaqueToken(32)
    const codeVerifier = generateOpaqueToken(48)
    await insertAdminLogin(hashSecret(state), hashSecret(browser), codeVerifier, new Date(Date.now() + loginMinutes * 60 * 1000))
    setCookie(event, browserCookie(), browser, {...cookieOptions(), maxAge: loginMinutes * 60})
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth")
    url.search = new URLSearchParams({
        client_id: adminGoogleClient().clientId,
        redirect_uri: callbackUrl(),
        response_type: "code",
        scope: "openid email profile",
        state,
        code_challenge: createHash("sha256").update(codeVerifier).digest("base64url"),
        code_challenge_method: "S256",
        prompt: "select_account"
    }).toString()
    return url.toString()
}

/** Validate the Google identity against the allow list and start a fresh admin session. */
export async function finishAdminLogin(event: H3Event): Promise<void> {
    const query = getQuery(event)
    const browser = getCookie(event, browserCookie())
    deleteCookie(event, browserCookie(), cookieOptions())
    if (typeof query.error === "string") {
        throw new AdminLoginError(query.error === "access_denied" ? "denied" : "failed", `Google returned ${query.error}`)
    }
    if (typeof query.state !== "string" || typeof query.code !== "string" || !browser) {
        throw new AdminLoginError("expired", "Missing sign-in state")
    }
    const transaction = await consumeAdminLogin(hashSecret(query.state), hashSecret(browser))
    if (!transaction) {
        throw new AdminLoginError("expired", "Sign-in transaction expired or belongs to another browser")
    }
    const client = adminGoogleClient()
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: {"Content-Type": "application/x-www-form-urlencoded"},
        body: new URLSearchParams({grant_type: "authorization_code", code: query.code, redirect_uri: callbackUrl(), client_id: client.clientId, client_secret: client.clientSecret, code_verifier: transaction.codeVerifier}),
        signal: AbortSignal.timeout(10_000)
    })
    if (!tokenResponse.ok) {
        throw new AdminLoginError("failed", `Google token endpoint returned ${tokenResponse.status}`)
    }
    const {access_token: accessToken} = (await tokenResponse.json()) as {access_token?: string}
    const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {headers: {Authorization: `Bearer ${accessToken}`}, signal: AbortSignal.timeout(10_000)})
    if (!accessToken || !profileResponse.ok) {
        throw new AdminLoginError("failed", `Google userinfo returned ${profileResponse.status}`)
    }
    const profile = (await profileResponse.json()) as {email?: string; email_verified?: boolean; name?: string}
    const email = profile.email?.trim().toLowerCase()
    if (!email || !isAllowedAdmin(email, profile.email_verified === true)) {
        logger.warn("Admin.login", "Rejected a Google account that is not an allow-listed, verified admin")
        throw new AdminLoginError("denied", "Not an admin")
    }
    // Rotate: a session cookie from before the sign-in never survives it.
    await endAdminSession(event)
    const token = generateOpaqueToken(32)
    const hours = getSettings().admin.session.hours
    await insertAdminSession(hashSecret(token), {email, name: profile.name?.trim() || email}, new Date(Date.now() + hours * 60 * 60 * 1000))
    setCookie(event, sessionCookie(), token, {...cookieOptions(), maxAge: hours * 60 * 60})
    logger.info("Admin.login", email, "Signed in")
}

/** Revoke the current admin session and clear its cookie. */
export async function endAdminSession(event: H3Event): Promise<void> {
    const token = getCookie(event, sessionCookie())
    if (token) {
        await deleteAdminSession(hashSecret(token))
    }
    deleteCookie(event, sessionCookie(), cookieOptions())
}
