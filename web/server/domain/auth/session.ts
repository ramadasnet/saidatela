// Create, validate, and serialize the parents dashboard cookie-backed sessions.
import type {H3Event} from "h3"
import type {SessionUser} from "~~/shared/types/api"
import type {FamilyDocument, UserDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {deleteSession, deleteSessionByTokenHash, getFamily, getSessionByTokenHash, getUser, insertSession, setLastLogin} from "../../data/records"
import {generateOpaqueToken, hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import {disableMcpForFamily, isMcpEnabled} from "../account/preferences"
import {mcpPlanMessage, planLimits} from "../family/entitlement"

export interface AuthContext {
    user: Doc<UserDocument>
    family: Doc<FamilyDocument>
}

export type SessionAudience = "dashboard" | "mcp"

export type SessionAccess = {ok: true} | {ok: false; statusCode: 401 | 403; statusMessage: string; revoke: boolean}

interface LoadedSession {
    user: Doc<UserDocument>
    scope?: "mcp"
    mcpGeneration?: number
    tokenHash: string
    fromCookie: boolean
}

// An assistant session stays valid only while MCP is on and its generation still matches the parent.
export function assistantSessionMatches(input: {mcpEnabled: boolean; sessionGeneration?: number; userGeneration?: number}): boolean {
    return input.mcpEnabled && (input.sessionGeneration ?? 0) === (input.userGeneration ?? 0)
}

// Assistant sessions open only the MCP endpoint, and only while the parent keeps MCP enabled on a
// plan that includes it. A dashboard login is unchanged. Disabling MCP or losing the plan revokes
// assistant sessions and leaves dashboard logins in place.
export function decideSessionAccess(input: {scope?: "mcp"; audience: SessionAudience; mcpEnabled: boolean; planAllowsMcp: boolean; sessionGeneration?: number; userGeneration?: number}): SessionAccess {
    if (input.audience === "dashboard") {
        if (input.scope === "mcp") {
            return {ok: false, statusCode: 401, statusMessage: "Authentication required", revoke: false}
        }
        return {ok: true}
    }
    if (input.scope === "mcp" && !assistantSessionMatches({mcpEnabled: input.mcpEnabled && input.planAllowsMcp, sessionGeneration: input.sessionGeneration, userGeneration: input.userGeneration})) {
        const statusMessage = !input.mcpEnabled ? "MCP access is disabled. Enable it in account preferences." : !input.planAllowsMcp ? mcpPlanMessage : "This assistant session is no longer valid. Create a new one in account preferences."
        return {ok: false, statusCode: 403, statusMessage, revoke: true}
    }
    if (input.scope !== "mcp") {
        if (!input.mcpEnabled) {
            return {ok: false, statusCode: 403, statusMessage: "MCP access is disabled. Enable it in account preferences.", revoke: false}
        }
        if (!input.planAllowsMcp) {
            return {ok: false, statusCode: 403, statusMessage: mcpPlanMessage, revoke: false}
        }
    }
    return {ok: true}
}

// Read the session token from the dashboard cookie or an Authorization bearer header.
// Both carry the same opaque session token created at login. There is no separate credential type.
export function readSessionToken(cookieValue: string | undefined, authorizationHeader: string | undefined): string | undefined {
    if (cookieValue) {
        return cookieValue
    }
    if (!authorizationHeader) {
        return undefined
    }
    const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim())
    return match?.[1]
}

// Store a dashboard session and return its token. Assistant sessions use issueAssistantSession.
export async function issueSession(userId: string): Promise<{token: string; expiresAt: Date}> {
    const settings = getSettings().auth
    const token = generateOpaqueToken(32)
    const now = new Date()
    const expiresAt = new Date(now.getTime() + settings.sessionDays * 24 * 60 * 60 * 1000)
    await insertSession({_id: createId(), userId, tokenHash: hashSecret(token), createdAt: now, expiresAt})
    logger.info("Session.create", `User ${userId}`, "Dashboard session")
    return {token, expiresAt}
}

// Issue an assistant session bound to the parent's current MCP generation.
// If MCP is turned off before the insert is confirmed, the new token is deleted.
export async function issueAssistantSession(userId: string): Promise<{token: string; expiresAt: Date}> {
    const settings = getSettings().auth
    const current = await getUser(userId)
    if (!current || !isMcpEnabled(current)) {
        throw createError({statusCode: 403, statusMessage: "Enable MCP in account preferences before connecting an assistant."})
    }
    const family = await getFamily(current.familyId)
    if (!family || !planLimits(family).mcp) {
        throw createError({statusCode: 403, statusMessage: mcpPlanMessage})
    }
    const generation = current.preferences?.mcpGeneration ?? 0
    const token = generateOpaqueToken(32)
    const now = new Date()
    const expiresAt = new Date(now.getTime() + settings.sessionDays * 24 * 60 * 60 * 1000)
    const sessionId = createId()
    await insertSession({_id: sessionId, userId, tokenHash: hashSecret(token), createdAt: now, expiresAt, scope: "mcp", mcpGeneration: generation})
    const confirmed = await getUser(userId)
    if (!confirmed || !assistantSessionMatches({mcpEnabled: isMcpEnabled(confirmed), sessionGeneration: generation, userGeneration: confirmed.preferences?.mcpGeneration})) {
        await deleteSession(sessionId)
        logger.info("Session.create", `User ${userId}`, "Assistant session discarded because MCP was turned off")
        throw createError({statusCode: 403, statusMessage: "Enable MCP in account preferences before connecting an assistant."})
    }
    logger.info("Session.create", `User ${userId}`, "Assistant session")
    return {token, expiresAt}
}

// Create a persistent session record and set its secure browser cookie.
export async function createSession(event: H3Event, userId: string): Promise<void> {
    const settings = getSettings().auth
    const {token} = await issueSession(userId)
    const durationSeconds = settings.sessionDays * 24 * 60 * 60
    await setLastLogin(userId, new Date())
    setCookie(event, settings.sessionCookie, token, {
        httpOnly: true,
        secure: getSettings().app.url.startsWith("https://"),
        sameSite: "lax",
        path: "/",
        maxAge: durationSeconds
    })
}

// Load the session behind the cookie or bearer token. Unknown and expired tokens are cleared from the cookie.
async function loadSession(event: H3Event): Promise<LoadedSession | null> {
    const cookieName = getSettings().auth.sessionCookie
    const cookie = getCookie(event, cookieName)
    const token = readSessionToken(cookie, getHeader(event, "authorization"))
    if (!token || !getSettings().security.sessionSecret) {
        return null
    }
    const session = await getSessionByTokenHash(hashSecret(token), new Date())
    if (!session) {
        logger.warn("Session.getCurrentUser", cookie ? "Expired or unknown session cookie" : "Expired or unknown session token")
        if (cookie) {
            deleteCookie(event, cookieName, {path: "/"})
        }
        return null
    }
    const user = await getUser(session.userId)
    if (!user) {
        return null
    }
    return {user, scope: session.scope, mcpGeneration: session.mcpGeneration, tokenHash: session.tokenHash, fromCookie: Boolean(cookie)}
}

// Drop an assistant cookie so the dashboard does not keep presenting a token it cannot use.
function clearAssistantCookie(event: H3Event, loaded: LoadedSession): void {
    if (loaded.scope === "mcp" && loaded.fromCookie) {
        deleteCookie(event, getSettings().auth.sessionCookie, {path: "/"})
    }
}

// Resolve the dashboard user. Assistant sessions are not dashboard logins.
export async function getCurrentUser(event: H3Event): Promise<Doc<UserDocument> | null> {
    const loaded = await loadSession(event)
    if (!loaded || loaded.scope === "mcp") {
        if (loaded) {
            clearAssistantCookie(event, loaded)
        }
        return null
    }
    return loaded.user
}

// Require a parent session for the dashboard or for MCP, then load the family.
export async function requireSession(event: H3Event, audience: SessionAudience): Promise<AuthContext> {
    const loaded = await loadSession(event)
    if (!loaded) {
        throw createError({statusCode: 401, statusMessage: "Authentication required"})
    }
    const family = await getFamily(loaded.user.familyId)
    if (!family) {
        logger.error("Session.requireAuth", `User ${loaded.user._id}`, "Family is missing")
        throw createError({statusCode: 500, statusMessage: "Family record is missing"})
    }
    const planAllowsMcp = planLimits(family).mcp
    const decision = decideSessionAccess({scope: loaded.scope, audience, mcpEnabled: isMcpEnabled(loaded.user), planAllowsMcp, sessionGeneration: loaded.mcpGeneration, userGeneration: loaded.user.preferences?.mcpGeneration})
    if (!decision.ok) {
        if (decision.revoke) {
            if (isMcpEnabled(loaded.user) && !planAllowsMcp) {
                // The family lost the plan entitlement: turn MCP off for every parent and drop all
                // assistant sessions, not just the token that was presented.
                await disableMcpForFamily(family._id)
                logger.info("Session.revoke", `User ${loaded.user._id}`, "Assistant sessions revoked because the plan does not include MCP")
            } else {
                await deleteSessionByTokenHash(loaded.tokenHash)
                logger.info("Session.revoke", `User ${loaded.user._id}`, "Assistant session revoked because MCP is unavailable")
            }
        }
        clearAssistantCookie(event, loaded)
        throw createError({statusCode: decision.statusCode, statusMessage: decision.statusMessage})
    }
    return {user: loaded.user, family}
}

// Require an authenticated parent and load the family the parent belongs to.
export async function requireAuth(event: H3Event): Promise<AuthContext> {
    return requireSession(event, "dashboard")
}

// Fail unless the signed-in parent owns the family (billing and member management).
export function assertFamilyOwner(context: AuthContext): void {
    if (context.family.ownerUserId !== context.user._id) {
        throw createError({statusCode: 403, statusMessage: "Only the family owner can do this"})
    }
}

// Require the family owner (billing and member management).
export async function requireOwner(event: H3Event): Promise<AuthContext> {
    const context = await requireAuth(event)
    assertFamilyOwner(context)
    return context
}

// Remove the current session record and clear the browser cookie.
export async function destroySession(event: H3Event): Promise<void> {
    const cookieName = getSettings().auth.sessionCookie
    const token = getCookie(event, cookieName)
    if (token) {
        const deleted = await deleteSessionByTokenHash(hashSecret(token))
        logger.info("Session.destroy", deleted ? "Session deleted" : "Session was already absent")
    }
    deleteCookie(event, cookieName, {path: "/"})
}

// Convert the database user into the public session payload.
export function serializeUser(context: AuthContext): SessionUser {
    return {
        id: context.user._id,
        email: context.user.email,
        displayName: context.user.displayName,
        avatarUrl: context.user.avatarUrl,
        familyId: context.family._id,
        isOwner: context.family.ownerUserId === context.user._id
    }
}

// Accept only safe local redirects after authentication.
export function normalizeRedirect(value: unknown, fallback = "/dashboard"): string {
    return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : fallback
}
