import {generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse} from "@simplewebauthn/server"
import {z} from "zod"
import {appLockIdleMs} from "~~/shared/app-lock"
import {consumeAppLockChallenge, deleteAppLock, getAppLockCredential, insertAppLockCredential, lockAppLock, renewAppLock, saveAppLockChallenge, unlockAppLock} from "../../data/app-lock"
import {appLockCookie, getAppUnlockHash, getAuthContext, serializeUser} from "../../domain/auth/session"
import {generateOpaqueToken, hashSecret} from "../../utils/codes"
import {localizedError} from "../../utils/i18n"
import {getSettings} from "../../utils/settings"

const bodySchema = z.object({
    action: z.enum(["register-options", "register", "unlock-options", "unlock", "renew", "disable"]),
    credential: z.unknown().optional()
})
const credentialSchema = z.object({
    id: z.string().max(2048),
    rawId: z.string().max(2048),
    type: z.literal("public-key"),
    clientExtensionResults: z.object({})
})
const registrationSchema = credentialSchema.extend({
    response: z.object({clientDataJSON: z.string(), attestationObject: z.string()})
})
const authenticationSchema = credentialSchema.extend({
    response: z.object({clientDataJSON: z.string(), authenticatorData: z.string(), signature: z.string(), userHandle: z.string().optional()})
})
const challengeLifetimeMs = 5 * 60 * 1000

export default defineEventHandler(async (event) => {
    setHeader(event, "Cache-Control", "no-store")
    const context = await getAuthContext(event)
    if (!context) {
        throw localizedError(401, "server.errors.authRequired")
    }
    const {sessionId, user, appLock} = context
    const {action, credential} = await readValidatedBody(event, bodySchema.parse)
    const {origin, hostname: rpID, protocol} = new URL(getSettings().app.url)
    const unlockCookieOptions = {httpOnly: true, secure: protocol === "https:", sameSite: "lax" as const, path: "/"}
    const now = Date.now()
    const challengeExpires = new Date(now + challengeLifetimeMs)
    const verificationError = () => localizedError(400, "server.errors.appLockVerification")
    const lockedError = () => localizedError(423, "server.errors.appLocked")

    if (action === "register-options" || action === "register") {
        if (appLock) {
            throw lockedError()
        }
        if (action === "register-options") {
            const options = await generateRegistrationOptions({
                rpName: getSettings().app.name,
                rpID,
                userID: new TextEncoder().encode(user._id),
                userName: user.email,
                authenticatorSelection: {authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required"}
            })
            await saveAppLockChallenge(sessionId, "register", options.challenge, challengeExpires)
            return {registration: options}
        }
        const challenge = await consumeAppLockChallenge(sessionId, "register")
        const response = registrationSchema.safeParse(credential)
        if (!response.success || !challenge) {
            throw verificationError()
        }
        const verification = await verifyRegistrationResponse({
            response: response.data,
            expectedChallenge: challenge,
            expectedOrigin: origin,
            expectedRPID: rpID,
            requireUserVerification: true
        }).catch(() => null)
        if (!verification?.verified) {
            throw verificationError()
        }
        const {id, publicKey, counter} = verification.registrationInfo.credential
        const token = generateOpaqueToken()
        if (!(await insertAppLockCredential(sessionId, id, Buffer.from(publicKey).toString("base64url"), counter, hashSecret(token), new Date(Date.now() + appLockIdleMs).toISOString()))) {
            throw lockedError()
        }
        setCookie(event, appLockCookie, token, unlockCookieOptions)
        return {ok: true}
    }

    if (!appLock) {
        throw verificationError()
    }
    if (action === "renew" || action === "disable") {
        const hash = getAppUnlockHash(event)
        const instant = new Date(now).toISOString()
        if (!hash) {
            throw lockedError()
        }
        if (action === "renew") {
            if (!(await renewAppLock(sessionId, hash, instant, new Date(now + appLockIdleMs).toISOString()))) {
                throw lockedError()
            }
        } else {
            if (!(await deleteAppLock(sessionId, hash, instant))) {
                throw lockedError()
            }
            deleteCookie(event, appLockCookie, unlockCookieOptions)
        }
        return {ok: true}
    }

    const saved = await getAppLockCredential(sessionId)
    if (!saved) {
        throw verificationError()
    }
    if (action === "unlock-options") {
        await lockAppLock(sessionId)
        const options = await generateAuthenticationOptions({
            rpID,
            allowCredentials: [{id: saved.credential_id, transports: ["internal"]}],
            userVerification: "required"
        })
        await saveAppLockChallenge(sessionId, "unlock", options.challenge, challengeExpires)
        return {authentication: options}
    }
    const challenge = await consumeAppLockChallenge(sessionId, "unlock")
    const response = authenticationSchema.safeParse(credential)
    if (!challenge || !response.success || response.data.id !== saved.credential_id) {
        throw verificationError()
    }
    const verification = await verifyAuthenticationResponse({
        response: response.data,
        expectedChallenge: challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
        credential: {id: saved.credential_id, publicKey: new Uint8Array(Buffer.from(saved.public_key, "base64url")), counter: saved.counter}
    }).catch(() => null)
    if (!verification?.verified) {
        throw verificationError()
    }
    const token = generateOpaqueToken()
    if (!(await unlockAppLock(sessionId, saved.credential_id, saved.counter, verification.authenticationInfo.newCounter, hashSecret(token), new Date(Date.now() + appLockIdleMs).toISOString()))) {
        throw lockedError()
    }
    setCookie(event, appLockCookie, token, unlockCookieOptions)
    return {user: serializeUser(context)}
})
