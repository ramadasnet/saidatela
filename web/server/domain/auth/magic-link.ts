// Passwordless email login: send a one time link and exchange it for a session.
import type {H3Event} from "h3"
import {collections} from "../../data/collections"
import {generateOpaqueToken, hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {enforceRateLimit} from "../../utils/rate-limit"
import {getSettings} from "../../utils/settings"
import {acceptInvite, findOrCreateUser} from "../family/account"
import {isMailConfigured, sendMail} from "../mail/send"
import {magicLinkEmail} from "../mail/templates"
import {createSession, normalizeRedirect} from "./session"

// Create a login token and email the link. Always responds the same way to avoid leaking accounts.
// Requests are throttled per client IP and per target address to prevent email bombing.
export async function requestMagicLink(event: H3Event, email: string, redirect: unknown, inviteToken?: string): Promise<void> {
    const normalized = email.trim().toLowerCase()
    enforceRateLimit(event, getSettings().rateLimit.magicLink, "magicLink", [`email:${normalized}`])
    if (!isMailConfigured()) {
        throw createError({statusCode: 503, statusMessage: "Email login is not configured"})
    }
    const settings = getSettings()
    const token = generateOpaqueToken(32)
    const now = new Date()
    const db = await collections()
    await db.loginTokens.deleteMany({email: normalized})
    await db.loginTokens.insertOne({
        email: normalized,
        tokenHash: hashSecret(token),
        redirect: normalizeRedirect(redirect),
        inviteToken,
        createdAt: now,
        expiresAt: new Date(now.getTime() + settings.auth.magicLinkMinutes * 60 * 1000)
    })
    const link = `${settings.app.url}/api/auth/magic-link/verify?token=${encodeURIComponent(token)}`
    await sendMail({to: normalized, ...magicLinkEmail(link, settings.auth.magicLinkMinutes)})
    logger.info("MagicLink.request", `Sent to ${normalized}`)
}

// Verify a magic link token, create the account when needed and start a session.
export async function verifyMagicLink(event: H3Event, token: string): Promise<string> {
    const db = await collections()
    const record = await db.loginTokens.findOneAndDelete({tokenHash: hashSecret(token), expiresAt: {$gt: new Date()}})
    if (!record) {
        logger.warn("MagicLink.verify", "Token is invalid or expired")
        throw createError({statusCode: 400, statusMessage: "This login link is invalid or has expired"})
    }
    const user = await findOrCreateUser({email: record.email})
    if (record.inviteToken) {
        await acceptInvite(user, record.inviteToken).catch((error) => logger.warn("MagicLink.verify", `User ${user._id.toHexString()}`, "Invite could not be accepted", error))
    }
    await createSession(event, user._id)
    logger.info("MagicLink.verify", `User ${user._id.toHexString()}`)
    return record.redirect || "/dashboard"
}
