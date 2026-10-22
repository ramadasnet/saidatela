// Apple ID token claims decide which account signs in, so a forged or replayed token must be rejected.
import {describe, expect, test} from "bun:test"

// Provider errors go through Nitro's auto-imported createError; stub it for the unit tests.
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const {appleProfileFromIdToken} = await import("../server/domain/auth/providers")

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
