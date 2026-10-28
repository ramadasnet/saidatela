import {describe, expect, test} from "bun:test"
import {generateKeyPairSync, verify} from "node:crypto"
import {readAppleIdToken, signAppleJwt} from "../server/domain/auth/apple"

// Token helpers call Nitro's auto-imported createError; stub it for the unit tests.
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const {privateKey, publicKey} = generateKeyPairSync("ec", {namedCurve: "P-256"})
const privateKeyPem = privateKey.export({type: "pkcs8", format: "pem"}).toString()

function decodePart(token: string, index: number) {
    return JSON.parse(Buffer.from(token.split(".")[index]!, "base64url").toString("utf8"))
}

function idToken(claims: Record<string, unknown>) {
    return `${Buffer.from(JSON.stringify({alg: "RS256"})).toString("base64url")}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`
}

describe("Apple sign in", () => {
    test("signs ES256 JWTs that verify with the public key", () => {
        const token = signAppleJwt("KEY123", privateKeyPem, {iss: "TEAM", iat: 1})
        const [header, payload, signature] = token.split(".")

        expect(decodePart(token, 0)).toEqual({alg: "ES256", kid: "KEY123"})
        expect(decodePart(token, 1)).toEqual({iss: "TEAM", iat: 1})
        expect(verify("sha256", Buffer.from(`${header}.${payload}`), {key: publicKey, dsaEncoding: "ieee-p1363"}, Buffer.from(signature!, "base64url"))).toBe(true)
    })

    test("reads a valid ID token and requires its issuer, audience, expiry, and nonce", () => {
        const now = 1_700_000_000_000
        const claims = {iss: "https://appleid.apple.com", aud: "com.example.web", sub: "001.abc", exp: now / 1000 + 600, nonce: "n1", email: "x@privaterelay.appleid.com", email_verified: "true"}
        const expected = {clientId: "com.example.web", nonce: "n1"}

        expect(readAppleIdToken(idToken(claims), expected, now)).toEqual({sub: "001.abc", email: "x@privaterelay.appleid.com", emailVerified: true})
        expect(() => readAppleIdToken(idToken({...claims, nonce: "other"}), expected, now)).toThrow("Apple returned an invalid ID token")
        expect(() => readAppleIdToken(idToken({...claims, aud: "other"}), expected, now)).toThrow("Apple returned an invalid ID token")
        expect(() => readAppleIdToken(idToken({...claims, iss: "https://evil.example"}), expected, now)).toThrow("Apple returned an invalid ID token")
        expect(() => readAppleIdToken(idToken({...claims, exp: now / 1000 - 1}), expected, now)).toThrow("Apple returned an invalid ID token")
        expect(() => readAppleIdToken("not-a-token", expected, now)).toThrow("Apple returned an invalid ID token")
    })

    test("treats an email without verification as unverified", () => {
        const now = 1_700_000_000_000
        const claims = {iss: "https://appleid.apple.com", aud: "id", sub: "s", exp: now / 1000 + 60, email: "a@example.com"}
        expect(readAppleIdToken(idToken(claims), {clientId: "id"}, now).emailVerified).toBe(false)
    })
})
