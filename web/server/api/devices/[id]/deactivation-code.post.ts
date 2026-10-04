// Generate a one time code that pauses the protection of a device from the child app.
import {collections} from "../../../data/collections"
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {generateShortCode, hashSecret} from "../../../utils/codes"
import logger from "../../../utils/logger"
import {enforceRateLimit} from "../../../utils/rate-limit"
import {getSettings} from "../../../utils/settings"

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const device = await requireFamilyDevice(event, family._id)
    // One time codes are short secrets: throttle their generation per user and per device.
    enforceRateLimit(event, getSettings().rateLimit.codeIssue, "codeIssue", [`user:${user._id.toHexString()}`, `device:${device._id.toHexString()}`])
    if (device.status !== "active") {
        throw createError({statusCode: 409, statusMessage: "This device has not been paired yet"})
    }
    const code = generateShortCode()
    const now = new Date()
    const expiresAt = new Date(now.getTime() + getSettings().devices.deactivationCodeMinutes * 60 * 1000)
    const db = await collections()
    await db.deactivationCodes.deleteMany({deviceId: device._id, usedAt: {$exists: false}})
    await db.deactivationCodes.insertOne({familyId: family._id, deviceId: device._id, codeHash: hashSecret(code), createdByUserId: user._id, createdAt: now, expiresAt})
    logger.info("Devices.deactivationCode", `Device ${device._id.toHexString()}`, `User ${user._id.toHexString()}`)
    return {code, expiresAt: expiresAt.toISOString()}
})
