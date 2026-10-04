// Issue a fresh pairing code for a device that has not completed pairing.
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {issuePairingCode} from "../../../domain/devices/pairing"
import {serializeDevice} from "../../../domain/devices/serialize"
import {enforceRateLimit} from "../../../utils/rate-limit"
import {getSettings} from "../../../utils/settings"

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const device = await requireFamilyDevice(event, family._id)
    // One time codes are short secrets: throttle their generation per user and per device.
    enforceRateLimit(event, getSettings().rateLimit.codeIssue, "codeIssue", [`user:${user._id.toHexString()}`, `device:${device._id.toHexString()}`])
    if (device.status !== "pending") {
        throw createError({statusCode: 409, statusMessage: "This device is already paired"})
    }
    const pairing = await issuePairingCode(device._id)
    return serializeDevice(device, pairing)
})
