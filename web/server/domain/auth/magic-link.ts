// Passwordless email login: send a one time link and exchange it for a session.
import type {H3Event} from "h3"
import {isValidTimezone} from "~~/shared/time"
import {createId} from "../../data/ids"
import {consumeLoginToken, deleteLoginTokens, findUserByEmail, insertLoginToken} from "../../data/records"
import {generateOpaqueToken, hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {enforceRateLimit} from "../../utils/rate-limit"
import {getSettings} from "../../utils/settings"
import {acceptInvite} from "../family/account"
import {reviewGuardian} from "../family/review"
import {isMailConfigured, sendMail} from "../mail/send"
import {magicLinkEmail} from "../mail/templates"
import {createSession, normalizeRedirect} from "./session"
import {currentLocale, localizedError} from "../../utils/i18n"

// Create a login token and email the link. Always responds the same way to avoid leaking accounts.
// Requests are throttled per client IP and per target address to prevent email bombing.
export async function requestMagicLink(event: H3Event, email: string, redirect: unknown, inviteToken?: string, timezone?: string): Promise<void> {
    const normalized = email.trim().toLowerCase()
    enforceRateLimit(event, getSettings().rateLimit.magicLink, "magicLink", [`email:${normalized}`])
    if (!isMailConfigured()) {
        throw localizedError(503, "server.errors.emailLoginNotConfigured")
    }
    const settings = getSettings()
    const token = generateOpaqueToken(32)
    const now = new Date()
    await deleteLoginTokens(normalized)
    await insertLoginToken({
        _id: createId(),
        email: normalized,
        tokenHash: hashSecret(token),
        redirect: normalizeRedirect(redirect),
        inviteToken,
        timezone: timezone && isValidTimezone(timezone) ? timezone : undefined,
        createdAt: now,
        expiresAt: new Date(now.getTime() + settings.auth.magicLinkMinutes * 60 * 1000)
    })
    const link = `${settings.app.url}/api/auth/magic-link/verify?token=${encodeURIComponent(token)}`
    await sendMail({to: normalized, sender: "noreply", ...magicLinkEmail(link, settings.auth.magicLinkMinutes, currentLocale())})
    logger.info("MagicLink.request", `Sent to ${normalized}`)
}

// Verify a magic link token and start a session. Magic links only sign in: they never create an
// account, so an email without a user fails instead of registering (reviewer domains sign in as the review family owner).
export async function verifyMagicLink(event: H3Event, token: string): Promise<string> {
    const record = await consumeLoginToken(hashSecret(token), new Date())
    if (!record) {
        logger.warn("MagicLink.verify", "Token is invalid or expired")
        throw localizedError(400, "server.errors.loginLinkInvalid")
    }
    const user = (await findUserByEmail(record.email)) ?? (await reviewGuardian(record.email))
    if (!user) {
        logger.warn("MagicLink.verify", `No account for ${record.email}`)
        throw localizedError(400, "server.errors.loginNoAccount")
    }
    // A failed invite acceptance still signs the user in, but sends them to the invite page where accepting shows the real error.
    let inviteFailed = false
    if (record.inviteToken) {
        await acceptInvite(user, record.inviteToken).catch((error) => {
            inviteFailed = true
            logger.warn("MagicLink.verify", `User ${user._id}`, "Invite could not be accepted", error)
        })
    }
    await createSession(event, user._id)
    logger.info("MagicLink.verify", `User ${user._id}`)
    if (inviteFailed && record.inviteToken) {
        return `/invite?token=${encodeURIComponent(record.inviteToken)}`
    }
    return record.redirect || "/dashboard"
}
