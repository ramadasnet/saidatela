// Guardian codes: time based one time passwords (RFC 6238, HMAC-SHA256) shown in the dashboard and
// verified offline by the device to pause protection (docs/device-api.md "Guardian codes").
import {createHmac} from "node:crypto"
import type {DeviceGuardianCode} from "~~/shared/types/api"
import {getSettings, requireSetting} from "../../utils/settings"

// Per device key derived from the device token hash: it is never stored and changes on every pairing.
function guardianKey(tokenHash: string): Buffer {
    const secret = requireSetting(getSettings().security.sessionSecret, "security.sessionSecret")
    return createHmac("sha256", secret).update(`guardian-code:${tokenHash}`).digest()
}

// RFC 4226 HOTP value for one counter, with dynamic truncation.
export function hotp(key: Buffer, counter: number, digits: number): string {
    const message = Buffer.alloc(8)
    message.writeBigUInt64BE(BigInt(counter))
    const hash = createHmac("sha256", key).update(message).digest()
    const offset = hash[hash.length - 1]! & 0x0f
    const value = ((hash[offset]! & 0x7f) << 24) | (hash[offset + 1]! << 16) | (hash[offset + 2]! << 8) | hash[offset + 3]!
    return String(value % 10 ** digits).padStart(digits, "0")
}

// Parameters the device needs to verify codes offline, or null for a device that was never paired.
export function guardianCodeParams(tokenHash: string | null | undefined): DeviceGuardianCode | null {
    if (!tokenHash) {
        return null
    }
    const {digits, periodSeconds, toleranceSteps} = getSettings().devices.guardianCode
    return {secret: guardianKey(tokenHash).toString("base64url"), digits, periodSeconds, toleranceSteps}
}

// The code of the current period and the last instant a device with a correct clock still accepts it.
export function currentGuardianCode(tokenHash: string, now = new Date()): {code: string; expiresAt: string} {
    const {digits, periodSeconds, toleranceSteps} = getSettings().devices.guardianCode
    const counter = Math.floor(now.getTime() / 1000 / periodSeconds)
    return {
        code: hotp(guardianKey(tokenHash), counter, digits),
        expiresAt: new Date((counter + toleranceSteps + 1) * periodSeconds * 1000).toISOString()
    }
}
