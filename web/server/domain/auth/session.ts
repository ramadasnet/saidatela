// Create, validate, and serialize the parents dashboard cookie-backed sessions.
import type {H3Event} from "h3"
import type {ObjectId} from "mongodb"
import type {SessionUser} from "~~/shared/types/api"
import type {FamilyDocument, UserDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import {generateOpaqueToken, hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"

export interface AuthContext {
    user: UserDocument & {_id: ObjectId}
    family: FamilyDocument & {_id: ObjectId}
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

// Store a new session and return its token. Login sets the cookie; an assistant reuses the same record.
export async function issueSession(userId: ObjectId): Promise<{token: string; expiresAt: Date}> {
    const settings = getSettings().auth
    const token = generateOpaqueToken(32)
    const now = new Date()
    const expiresAt = new Date(now.getTime() + settings.sessionDays * 24 * 60 * 60 * 1000)
    const db = await collections()
    await db.sessions.insertOne({userId, tokenHash: hashSecret(token), createdAt: now, expiresAt})
    logger.info("Session.create", `User ${userId.toHexString()}`)
    return {token, expiresAt}
}

// Create a persistent session record and set its secure browser cookie.
export async function createSession(event: H3Event, userId: ObjectId): Promise<void> {
    const settings = getSettings().auth
    const {token} = await issueSession(userId)
    const durationSeconds = settings.sessionDays * 24 * 60 * 60
    const db = await collections()
    await db.users.updateOne({_id: userId}, {$set: {lastLoginAt: new Date()}})
    setCookie(event, settings.sessionCookie, token, {
        httpOnly: true,
        secure: getSettings().app.url.startsWith("https://"),
        sameSite: "lax",
        path: "/",
        maxAge: durationSeconds
    })
}

// Resolve the authenticated user from a valid, unexpired session cookie or bearer token.
export async function getCurrentUser(event: H3Event): Promise<(UserDocument & {_id: ObjectId}) | null> {
    const cookieName = getSettings().auth.sessionCookie
    const cookie = getCookie(event, cookieName)
    const token = readSessionToken(cookie, getHeader(event, "authorization"))
    if (!token || !getSettings().security.sessionSecret) {
        return null
    }
    const db = await collections()
    const session = await db.sessions.findOne({tokenHash: hashSecret(token), expiresAt: {$gt: new Date()}})
    if (!session) {
        logger.warn("Session.getCurrentUser", cookie ? "Expired or unknown session cookie" : "Expired or unknown session token")
        if (cookie) {
            deleteCookie(event, cookieName, {path: "/"})
        }
        return null
    }
    return db.users.findOne({_id: session.userId}) as Promise<(UserDocument & {_id: ObjectId}) | null>
}

// Require an authenticated parent and load the family the parent belongs to.
export async function requireAuth(event: H3Event): Promise<AuthContext> {
    const user = await getCurrentUser(event)
    if (!user) {
        throw createError({statusCode: 401, statusMessage: "Authentication required"})
    }
    const db = await collections()
    const family = (await db.families.findOne({_id: user.familyId})) as (FamilyDocument & {_id: ObjectId}) | null
    if (!family) {
        logger.error("Session.requireAuth", `User ${user._id.toHexString()}`, "Family is missing")
        throw createError({statusCode: 500, statusMessage: "Family record is missing"})
    }
    return {user, family}
}

// Require the family owner (billing and member management).
export async function requireOwner(event: H3Event): Promise<AuthContext> {
    const context = await requireAuth(event)
    if (!context.family.ownerUserId.equals(context.user._id)) {
        throw createError({statusCode: 403, statusMessage: "Only the family owner can do this"})
    }
    return context
}

// Remove the current session record and clear the browser cookie.
export async function destroySession(event: H3Event): Promise<void> {
    const cookieName = getSettings().auth.sessionCookie
    const token = getCookie(event, cookieName)
    if (token) {
        const db = await collections()
        const result = await db.sessions.deleteOne({tokenHash: hashSecret(token)})
        logger.info("Session.destroy", result.deletedCount ? "Session deleted" : "Session was already absent")
    }
    deleteCookie(event, cookieName, {path: "/"})
}

// Convert the database user into the public session payload.
export function serializeUser(context: AuthContext): SessionUser {
    return {
        id: context.user._id.toHexString(),
        email: context.user.email,
        displayName: context.user.displayName,
        avatarUrl: context.user.avatarUrl,
        familyId: context.family._id.toHexString(),
        isOwner: context.family.ownerUserId.equals(context.user._id)
    }
}

// Accept only safe local redirects after authentication.
export function normalizeRedirect(value: unknown, fallback = "/dashboard"): string {
    return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : fallback
}
