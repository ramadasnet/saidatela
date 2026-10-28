// Sign the ES256 tokens required by Sign in with Apple, and read Apple ID tokens.
import {createPrivateKey, sign} from "node:crypto"
import {readFileSync} from "node:fs"

export const appleIssuer = "https://appleid.apple.com"
const clientSecretSeconds = 5 * 60

function base64UrlJson(value: object): string {
    return Buffer.from(JSON.stringify(value)).toString("base64url")
}

// ES256 JWTs carry the raw r||s signature, not the DER encoding Node produces by default.
export function signAppleJwt(keyId: string, privateKey: string, payload: Record<string, unknown>): string {
    const input = `${base64UrlJson({alg: "ES256", kid: keyId})}.${base64UrlJson(payload)}`
    const signature = sign("sha256", Buffer.from(input), {key: createPrivateKey(privateKey), dsaEncoding: "ieee-p1363"})
    return `${input}.${signature.toString("base64url")}`
}

// The .p8 signing key can be stored inline (with escaped or real newlines) or as a file path.
function readPrivateKey(raw: string): string {
    const value = raw.trim()
    return value.includes("PRIVATE KEY") ? value.replace(/\\n/g, "\n") : readFileSync(value, "utf8")
}

// Sign in with Apple authenticates the token request with a short-lived JWT instead of a static client secret.
export function appleClientSecret(apple: {clientId: string; teamId: string; keyId: string; privateKey: string}, now = Date.now()): string {
    const issuedAt = Math.floor(now / 1000)
    return signAppleJwt(apple.keyId, readPrivateKey(apple.privateKey), {
        iss: apple.teamId,
        iat: issuedAt,
        exp: issuedAt + clientSecretSeconds,
        aud: appleIssuer,
        sub: apple.clientId
    })
}

export interface AppleIdTokenClaims {
    sub: string
    email?: string
    emailVerified: boolean
}

/**
 * Read the claims of an ID token received directly from Apple's token endpoint.
 * TLS already authenticates that response, so the signature is not checked (OpenID Connect Core 3.1.3.7).
 */
export function readAppleIdToken(idToken: string, expected: {clientId: string; nonce?: string}, now = Date.now()): AppleIdTokenClaims {
    let claims: Record<string, unknown> | undefined
    try {
        claims = JSON.parse(Buffer.from(idToken.split(".")[1] || "", "base64url").toString("utf8"))
    } catch {
        claims = undefined
    }
    const audience = claims?.aud
    const audienceMatches = Array.isArray(audience) ? audience.includes(expected.clientId) : audience === expected.clientId
    const valid = claims?.iss === appleIssuer && audienceMatches && typeof claims.sub === "string" && Boolean(claims.sub) && typeof claims.exp === "number" && claims.exp * 1000 > now && (!expected.nonce || claims.nonce === expected.nonce)
    if (!valid) {
        throw createError({statusCode: 502, statusMessage: "Apple returned an invalid ID token"})
    }
    const email = typeof claims!.email === "string" && claims!.email.trim() ? claims!.email.trim() : undefined
    return {
        sub: claims!.sub as string,
        email,
        // Apple sends booleans as strings in some ID tokens.
        emailVerified: Boolean(email) && (claims!.email_verified === true || claims!.email_verified === "true")
    }
}
