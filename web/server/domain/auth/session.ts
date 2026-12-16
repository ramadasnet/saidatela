// Create, validate, and serialize the parents dashboard cookie-backed sessions.
import type {H3Event} from "h3"
import {localeCookie, matchLocale} from "~~/shared/i18n"
import {defaultMeasurementSystem} from "~~/shared/measurement"
import type {SessionUser} from "~~/shared/types/api"
import type {FamilyDocument, UserDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {removeSessionPushSubscription} from "../../data/push-subscriptions"
import {deleteSessionByTokenHash, getSessionAccount, getUser, insertSession, setLastLogin, updateUserPreferences} from "../../data/records"
import {generateOpaqueToken, hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {getSettings, loginFlags} from "../../utils/settings"
import {localizedError, requestLocale, tr} from "../../utils/i18n"

export const appLockCookie = "saidatela_app_unlock"
// Set when a guardian leaves an enrolled app lock for email sign in: OAuth could reuse a provider session that is
// still signed in on the device, so only an email link may sign in here until one does, or for an hour. The window
// stays short because an installed iOS app does not share cookies with Safari, where the emailed link may open.
export const appLockRecoveryCookie = "saidatela_app_lock_recovery"
const appLockRecoverySeconds = 60 * 60

export function hasAppLockRecovery(event: H3Event) {
    return Boolean(getCookie(event, appLockRecoveryCookie)) && loginFlags(getSettings()).magicLinkLogin
}

export function startAppLockRecovery(event: H3Event) {
    setCookie(event, appLockRecoveryCookie, "1", {httpOnly: true, secure: getSettings().app.url.startsWith("https://"), sameSite: "lax", path: "/", maxAge: appLockRecoverySeconds})
}

export type AppLockOAuthBlock = "recovery" | "locked"

// Provider sign in must not replace a session the app lock guards: neither while this browser recovers from the lock
// by email, nor while it still holds a locked session (a provider still signed in on the device would get back in
// without the lock). Only when email sign in is configured, so a browser is never left with no way to sign in.
export async function oauthBlockedByAppLock(event: H3Event): Promise<AppLockOAuthBlock | null> {
    if (!loginFlags(getSettings()).magicLinkLogin) {
        return null
    }
    if (getCookie(event, appLockRecoveryCookie)) {
        return "recovery"
    }
    const tokenHash = getSessionTokenHash(event)
    const session = tokenHash ? await getSessionAccount(tokenHash, new Date()) : null
    return session?.user && session.appLock && !hasAppUnlock(session.appLock, getAppUnlockHash(event)) ? "locked" : null
}

// Where a refused provider sign in goes: the lock screen for a locked session, otherwise the email-only login.
export function appLockOAuthRedirect(block: AppLockOAuthBlock, redirect: unknown): string {
    const target = normalizeRedirect(redirect)
    if (block === "locked") {
        return `/dashboard/unlock?redirect=${encodeURIComponent(target)}`
    }
    return `/login?${new URLSearchParams({recovery: "1", redirect: target, error: tr("server.errors.appLockEmailOnly")}).toString()}`
}

export interface AuthContext {
    user: Doc<UserDocument>
    family: Doc<FamilyDocument>
}

// Store a dashboard session and return its token.
export async function issueSession(userId: string): Promise<{token: string; expiresAt: Date}> {
    const settings = getSettings().auth
    const token = generateOpaqueToken(32)
    const now = new Date()
    const expiresAt = new Date(now.getTime() + settings.session.days * 24 * 60 * 60 * 1000)
    await insertSession({_id: createId(), userId, tokenHash: hashSecret(token), createdAt: now, expiresAt})
    logger.info("Session.create", `User ${userId}`, "Dashboard session")
    return {token, expiresAt}
}

// Create a persistent session record and set its secure browser cookie.
export async function createSession(event: H3Event, userId: string): Promise<void> {
    const settings = getSettings().auth
    const {token} = await issueSession(userId)
    const durationSeconds = settings.session.days * 24 * 60 * 60
    await setLastLogin(userId, new Date())
    await syncLocale(event, userId)
    deleteCookie(event, appLockRecoveryCookie, {path: "/"})
    setCookie(event, settings.session.cookie, token, {
        httpOnly: true,
        secure: getSettings().app.url.startsWith("https://"),
        sameSite: "lax",
        path: "/",
        maxAge: durationSeconds
    })
}

// Keep the browser and account languages in step at login: a language picked in this browser is
// saved, otherwise the saved language is restored, otherwise the browser language is saved.
async function syncLocale(event: H3Event, userId: string): Promise<void> {
    const user = await getUser(userId)
    if (!user) {
        return
    }
    const chosen = matchLocale(getCookie(event, localeCookie))
    const saved = matchLocale(user.preferences?.locale)
    if (!chosen && saved) {
        setCookie(event, localeCookie, saved, {sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365})
        event.context.locale = saved
        return
    }
    const locale = chosen ?? requestLocale(event)
    if (locale !== user.preferences?.locale) {
        await updateUserPreferences(userId, {locale}, new Date())
    }
}

export function getSessionTokenHash(event: H3Event): string | null {
    const {auth, security} = getSettings()
    const token = getCookie(event, auth.session.cookie)
    return token && security.sessionSecret ? hashSecret(token) : null
}

// Load the session behind the dashboard cookie. Unknown and expired tokens are cleared from the cookie.
export async function getAuthContext(event: H3Event) {
    const tokenHash = getSessionTokenHash(event)
    if (!tokenHash) {
        return null
    }
    const session = await getSessionAccount(tokenHash, new Date())
    if (!session) {
        logger.warn("Session.getCurrentUser", "Expired or unknown session cookie")
        deleteCookie(event, getSettings().auth.session.cookie, {path: "/"})
        return null
    }
    const {user, family} = session
    if (!user) {
        return null
    }
    if (!family) {
        logger.error("Session.requireAuth", `User ${user._id}`, "Family is missing")
        throw localizedError(500, "server.errors.familyMissing")
    }
    return {user, family, sessionId: session.id, appLock: session.appLock}
}

export function getAppUnlockHash(event: H3Event) {
    const token = getCookie(event, appLockCookie)
    return token ? hashSecret(token) : null
}

export function hasAppUnlock(lock: {hash: string | null; expiresAt: string | null}, hash: string | null, now = new Date().toISOString()) {
    return Boolean(hash && lock.hash === hash && lock.expiresAt && lock.expiresAt > now)
}

// Require an authenticated parent and load the family the parent belongs to.
export async function requireAuth(event: H3Event) {
    const context = await getAuthContext(event)
    if (!context) {
        throw localizedError(401, "server.errors.authRequired")
    }
    if (context.appLock && !hasAppUnlock(context.appLock, getAppUnlockHash(event))) {
        throw localizedError(423, "server.errors.appLocked")
    }
    return context
}

// Fail unless the signed-in parent owns the family (billing and member management).
export function assertFamilyOwner(context: AuthContext): void {
    if (context.family.ownerUserId !== context.user._id) {
        throw localizedError(403, "server.errors.ownerOnly")
    }
}

// Require the family owner (billing and member management).
export async function requireOwner(event: H3Event): Promise<AuthContext> {
    const context = await requireAuth(event)
    assertFamilyOwner(context)
    return context
}

// Remove the current session record and clear the browser cookie.
export async function destroySession(event: H3Event, pushEndpoint?: string): Promise<void> {
    const cookieName = getSettings().auth.session.cookie
    const token = getCookie(event, cookieName)
    if (token) {
        const tokenHash = hashSecret(token)
        if (pushEndpoint) {
            try {
                await removeSessionPushSubscription(tokenHash, pushEndpoint)
            } catch (error) {
                logger.warn("Session.destroy", "Push subscription removal failed", error)
            }
        }
        const deleted = await deleteSessionByTokenHash(tokenHash)
        logger.info("Session.destroy", deleted ? "Session deleted" : "Session was already absent")
    }
    deleteCookie(event, cookieName, {path: "/"})
    deleteCookie(event, appLockCookie, {path: "/"})
}

// Convert the database user into the public session payload.
export function serializeUser(context: AuthContext): SessionUser {
    return {
        id: context.user._id,
        email: context.user.email,
        displayName: context.user.displayName,
        avatarUrl: context.user.avatarUrl,
        familyId: context.family._id,
        isOwner: context.family.ownerUserId === context.user._id,
        measurementSystem: context.user.preferences?.measurementSystem ?? defaultMeasurementSystem
    }
}

// Accept only safe local redirects after authentication.
export function normalizeRedirect(value: unknown, fallback = "/dashboard"): string {
    return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : fallback
}
