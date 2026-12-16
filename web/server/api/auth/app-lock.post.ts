import {z} from "zod"
import {appLockIdleMs} from "~~/shared/app-lock"
import {deleteAppLock, renewAppLock} from "../../data/app-lock"
import {appLockLockedError, appLockVerificationError, beginAppLockEnrollment, beginAppLockUnlock, finishAppLockEnrollment, finishAppLockUnlock} from "../../domain/auth/app-lock"
import {appLockCookie, getAppUnlockHash, getAuthContext, serializeUser} from "../../domain/auth/session"
import {localizedError} from "../../utils/i18n"
import {getSettings} from "../../utils/settings"

const bodySchema = z.object({
    action: z.enum(["register-options", "register", "unlock-options", "unlock", "renew", "disable"]),
    credential: z.unknown().optional()
})

export default defineEventHandler(async (event) => {
    setHeader(event, "Cache-Control", "no-store")
    const context = await getAuthContext(event)
    if (!context) {
        throw localizedError(401, "server.errors.authRequired")
    }
    const {sessionId, user, appLock} = context
    const {action, credential} = await readValidatedBody(event, bodySchema.parse)
    const {origin, hostname, protocol} = new URL(getSettings().app.url)
    const rp = {name: getSettings().app.name, id: hostname, origin}
    const unlockCookieOptions = {httpOnly: true, secure: protocol === "https:", sameSite: "lax" as const, path: "/"}
    const now = Date.now()

    if (action === "register-options" || action === "register") {
        if (appLock) {
            throw appLockLockedError()
        }
        if (action === "register-options") {
            return {registration: await beginAppLockEnrollment(sessionId, user, rp, now)}
        }
        setCookie(event, appLockCookie, await finishAppLockEnrollment(sessionId, credential, rp), unlockCookieOptions)
        return {ok: true}
    }

    if (!appLock) {
        throw appLockVerificationError()
    }
    if (action === "renew" || action === "disable") {
        const hash = getAppUnlockHash(event)
        const instant = new Date(now).toISOString()
        if (!hash) {
            throw appLockLockedError()
        }
        if (action === "renew") {
            if (!(await renewAppLock(sessionId, hash, instant, new Date(now + appLockIdleMs).toISOString()))) {
                throw appLockLockedError()
            }
        } else {
            if (!(await deleteAppLock(sessionId, hash, instant))) {
                throw appLockLockedError()
            }
            deleteCookie(event, appLockCookie, unlockCookieOptions)
        }
        return {ok: true}
    }

    if (action === "unlock-options") {
        return {authentication: await beginAppLockUnlock(sessionId, rp, now)}
    }
    setCookie(event, appLockCookie, await finishAppLockUnlock(sessionId, credential, rp), unlockCookieOptions)
    return {user: serializeUser(context)}
})
