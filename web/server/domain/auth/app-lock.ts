// WebAuthn ceremonies behind the PWA app lock. Each enrollment is bound to one dashboard session.
import {generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse} from "@simplewebauthn/server"
import {z} from "zod"
import {appLockIdleMs} from "~~/shared/app-lock"
import {consumeAppLockChallenge, getAppLockCredential, insertAppLockCredential, lockAppLock, saveAppLockChallenge, unlockAppLock} from "../../data/app-lock"
import {generateOpaqueToken, hashSecret} from "../../utils/codes"
import {localizedError} from "../../utils/i18n"

export interface RelyingParty {
    name: string
    id: string
    origin: string
}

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

export const appLockVerificationError = () => localizedError(400, "server.errors.appLockVerification")
export const appLockLockedError = () => localizedError(423, "server.errors.appLocked")

function challengeExpiry(now: number) {
    return new Date(now + challengeLifetimeMs)
}

function unlockExpiry() {
    return new Date(Date.now() + appLockIdleMs).toISOString()
}

// Platform authenticators keep one passkey per (RP ID, user handle): reusing the account id would make a second
// session's enrollment replace the first one's passkey. Each enrollment therefore gets its own random handle,
// which carries no personal data; the email stays as the human-readable name shown by the device.
export async function beginAppLockEnrollment(sessionId: string, user: {email: string; displayName?: string}, rp: RelyingParty, now = Date.now()) {
    const options = await generateRegistrationOptions({
        rpName: rp.name,
        rpID: rp.id,
        userID: crypto.getRandomValues(new Uint8Array(32)),
        userName: user.email,
        userDisplayName: user.displayName || user.email,
        authenticatorSelection: {authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required"}
    })
    await saveAppLockChallenge(sessionId, "register", options.challenge, challengeExpiry(now))
    return options
}

// Verify the new passkey and store it with an unlocked lease. Returns the unlock token for the cookie.
export async function finishAppLockEnrollment(sessionId: string, credential: unknown, rp: RelyingParty) {
    const challenge = await consumeAppLockChallenge(sessionId, "register")
    const response = registrationSchema.safeParse(credential)
    if (!response.success || !challenge) {
        throw appLockVerificationError()
    }
    const verification = await verifyRegistrationResponse({
        response: response.data,
        expectedChallenge: challenge,
        expectedOrigin: rp.origin,
        expectedRPID: rp.id,
        requireUserVerification: true
    }).catch(() => null)
    if (!verification?.verified) {
        throw appLockVerificationError()
    }
    const {id, publicKey, counter} = verification.registrationInfo.credential
    const token = generateOpaqueToken()
    if (!(await insertAppLockCredential(sessionId, id, Buffer.from(publicKey).toString("base64url"), counter, hashSecret(token), unlockExpiry()))) {
        throw appLockLockedError()
    }
    return token
}

// Showing the lock screen revokes the current lease, then asks the session's own passkey for a fresh assertion.
export async function beginAppLockUnlock(sessionId: string, rp: RelyingParty, now = Date.now()) {
    const saved = await getAppLockCredential(sessionId)
    if (!saved) {
        throw appLockVerificationError()
    }
    await lockAppLock(sessionId)
    const options = await generateAuthenticationOptions({
        rpID: rp.id,
        allowCredentials: [{id: saved.credential_id, transports: ["internal"]}],
        userVerification: "required"
    })
    await saveAppLockChallenge(sessionId, "unlock", options.challenge, challengeExpiry(now))
    return options
}

// Verify the assertion and start a new lease. Returns the unlock token for the cookie.
export async function finishAppLockUnlock(sessionId: string, credential: unknown, rp: RelyingParty) {
    const saved = await getAppLockCredential(sessionId)
    if (!saved) {
        throw appLockVerificationError()
    }
    const challenge = await consumeAppLockChallenge(sessionId, "unlock")
    const response = authenticationSchema.safeParse(credential)
    if (!challenge || !response.success || response.data.id !== saved.credential_id) {
        throw appLockVerificationError()
    }
    const verification = await verifyAuthenticationResponse({
        response: response.data,
        expectedChallenge: challenge,
        expectedOrigin: rp.origin,
        expectedRPID: rp.id,
        requireUserVerification: true,
        credential: {id: saved.credential_id, publicKey: new Uint8Array(Buffer.from(saved.public_key, "base64url")), counter: saved.counter}
    }).catch(() => null)
    if (!verification?.verified) {
        throw appLockVerificationError()
    }
    const token = generateOpaqueToken()
    if (!(await unlockAppLock(sessionId, saved.credential_id, saved.counter, verification.authenticationInfo.newCounter, hashSecret(token), unlockExpiry()))) {
        throw appLockLockedError()
    }
    return token
}
