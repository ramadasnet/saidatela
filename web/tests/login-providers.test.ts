// ID token claims decide which account signs in: forged or replayed Apple tokens and Microsoft
// work accounts (whose email the organization controls) must be rejected before linking by email.
import {describe, expect, test} from "bun:test"
import {generateKeyPairSync, verify} from "node:crypto"

// Provider errors go through Nitro's auto-imported createError; stub it for the unit tests.
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const {appleClientSecret, appleProfileFromIdToken, assertMicrosoftConsumer} = await import("../server/domain/auth/providers")

// Build an unsigned ID token with the given claims.
function idToken(claims: Record<string, unknown>): string {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
    return `${encode({alg: "RS256"})}.${encode(claims)}.signature`
}

describe("appleProfileFromIdToken", () => {
    const now = Date.parse("2026-10-22T12:00:00.000Z")
    const valid = {iss: "https://appleid.apple.com", aud: "app.saidatela.web", exp: now / 1000 + 600, nonce: "nonce-1", sub: "001234.abc", email: "Pat@Example.com", email_verified: "true"}

    test("reads the subject and the verified email", () => {
        expect(appleProfileFromIdToken(idToken(valid), "app.saidatela.web", "nonce-1", now)).toEqual({id: "001234.abc", email: "Pat@Example.com", emailVerified: true})
        expect(appleProfileFromIdToken(idToken({...valid, aud: ["other.client", "app.saidatela.web"]}), "app.saidatela.web", "nonce-1", now).id).toBe("001234.abc")
    })

    test("treats a missing verification flag as unverified", () => {
        expect(appleProfileFromIdToken(idToken({...valid, email_verified: undefined}), "app.saidatela.web", "nonce-1", now).emailVerified).toBe(false)
    })

    test("rejects tokens for another client, issuer or login, and expired tokens", () => {
        for (const claims of [
            {...valid, aud: "other.client"},
            {...valid, iss: "https://evil.example"},
            {...valid, nonce: "nonce-2"},
            {...valid, exp: now / 1000 - 1}
        ]) {
            expect(() => appleProfileFromIdToken(idToken(claims), "app.saidatela.web", "nonce-1", now)).toThrow()
        }
        expect(() => appleProfileFromIdToken(idToken({...valid, nonce: undefined}), "app.saidatela.web", undefined, now)).toThrow()
        expect(() => appleProfileFromIdToken(undefined, "app.saidatela.web", "nonce-1", now)).toThrow()
        expect(() => appleProfileFromIdToken("garbage", "app.saidatela.web", "nonce-1", now)).toThrow()
    })
})

describe("appleClientSecret", () => {
    const {privateKey, publicKey} = generateKeyPairSync("ec", {namedCurve: "P-256"})
    const privateKeyPem = privateKey.export({type: "pkcs8", format: "pem"}).toString()

    test("signs an ES256 JWT that verifies with the public key", () => {
        const token = appleClientSecret({clientId: "app.saidatela.web", teamId: "TEAM", keyId: "KEY123", privateKey: privateKeyPem})
        const [header, payload, signature] = token.split(".")
        const claims = JSON.parse(Buffer.from(payload!, "base64url").toString("utf8"))

        expect(JSON.parse(Buffer.from(header!, "base64url").toString("utf8"))).toEqual({alg: "ES256", kid: "KEY123"})
        expect(claims).toMatchObject({iss: "TEAM", aud: "https://appleid.apple.com", sub: "app.saidatela.web"})
        expect(claims.exp - claims.iat).toBe(300)
        expect(verify("sha256", Buffer.from(`${header}.${payload}`), {key: publicKey, dsaEncoding: "ieee-p1363"}, Buffer.from(signature!, "base64url"))).toBe(true)
    })
})

describe("assertMicrosoftConsumer", () => {
    const consumer = {aud: "ms-client", tid: "9188040d-6c67-4c5b-b112-36a304b66dad"}

    test("accepts personal accounts", () => {
        expect(() => assertMicrosoftConsumer(idToken(consumer), "ms-client")).not.toThrow()
    })

    test("rejects work and school accounts, other clients and missing tokens", () => {
        expect(() => assertMicrosoftConsumer(idToken({...consumer, tid: "72f988bf-86f1-41af-91ab-2d7cd011db47"}), "ms-client")).toThrow(/personal Microsoft accounts/)
        expect(() => assertMicrosoftConsumer(idToken({...consumer, aud: "other"}), "ms-client")).toThrow()
        expect(() => assertMicrosoftConsumer(undefined, "ms-client")).toThrow()
    })
})
