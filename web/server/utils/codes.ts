// Generate and hash the short codes used for pairing, deactivation, sessions and magic links.
import {createHmac, randomBytes, randomInt, timingSafeEqual} from "node:crypto"
import {getSettings, requireSetting} from "./settings"

// Uppercase letters and digits without the ambiguous 0, O, 1 and I.
const codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

// Create a random human friendly code of the configured length.
export function generateShortCode(length = getSettings().devices.pairing.codeLength): string {
    let code = ""
    for (let i = 0; i < length; i++) {
        code += codeAlphabet[randomInt(codeAlphabet.length)]
    }
    return code
}

// Normalize user input before comparing it with a stored code hash.
export function normalizeShortCode(value: string): string {
    return value.replace(/[\s-]/g, "").toUpperCase()
}

// Create an opaque random token (sessions, device tokens, magic links).
export function generateOpaqueToken(bytes = 48): string {
    return randomBytes(bytes).toString("base64url")
}

// Hash a token or code with the application secret before persisting it.
export function hashSecret(value: string): string {
    const secret = requireSetting(getSettings().security.sessionSecret, "security.sessionSecret")
    return createHmac("sha256", secret).update(value).digest("base64url")
}

// Compare two hashes in constant time.
export function hashesMatch(a: string, b: string): boolean {
    const bufferA = Buffer.from(a)
    const bufferB = Buffer.from(b)
    return bufferA.length === bufferB.length && timingSafeEqual(bufferA, bufferB)
}
