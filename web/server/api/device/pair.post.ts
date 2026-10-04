// Link a child app installation to a pending device using the pairing code.
import {z} from "zod"
import type {DevicePairResponse} from "~~/shared/types/api"
import type {ChildDocument, FamilyDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import {findDeviceByPairingCode} from "../../domain/devices/pairing"
import {buildDeviceState} from "../../domain/devices/state"
import {recordEvent} from "../../domain/events/record"
import {addNotification} from "../../domain/notifications/notify"
import {generateOpaqueToken, hashSecret, normalizeShortCode} from "../../utils/codes"
import logger from "../../utils/logger"
import {enforceRateLimit} from "../../utils/rate-limit"
import {getSettings} from "../../utils/settings"

const bodySchema = z.object({
    code: z.string().min(6).max(20),
    platform: z.enum(["android", "ios"]),
    name: z.string().trim().max(60).optional(),
    model: z.string().trim().max(120).optional(),
    osVersion: z.string().trim().max(40).optional(),
    appVersion: z.string().trim().max(40).optional(),
    pushToken: z.string().max(4096).optional()
})

export default defineEventHandler(async (event) => {
    const body = await readValidatedBody(event, bodySchema.parse)
    const code = normalizeShortCode(body.code)
    // Pairing codes are short secrets: throttle per client IP and per code to slow brute force.
    enforceRateLimit(event, getSettings().rateLimit.devicePair, "devicePair", [`code:${code}`])
    const device = await findDeviceByPairingCode(code)
    if (!device) {
        logger.warn("Device.pair", "Invalid or expired pairing code")
        throw createError({statusCode: 403, statusMessage: "Invalid or expired pairing code"})
    }
    if (device.platform !== body.platform) {
        throw createError({statusCode: 400, statusMessage: `This device was registered as ${device.platform}`})
    }
    const db = await collections()
    const token = generateOpaqueToken(48)
    const now = new Date()
    // Atomically claim the device so a code can only be consumed once.
    const claimed = await db.devices.findOneAndUpdate(
        {_id: device._id, status: "pending"},
        {
            $set: {
                status: "active",
                tokenHash: hashSecret(token),
                model: body.model,
                osVersion: body.osVersion,
                appVersion: body.appVersion,
                pushToken: body.pushToken,
                pushProvider: body.pushToken ? "fcm" : undefined,
                lastSeenAt: now,
                pairedAt: now,
                updatedAt: now
            },
            $unset: {pairingCodeHash: "", pairingCodeExpiresAt: ""}
        },
        {returnDocument: "after"}
    )
    if (!claimed) {
        throw createError({statusCode: 409, statusMessage: "This pairing code was already used"})
    }
    const [child, family] = await Promise.all([db.children.findOne({_id: device.childId}), db.families.findOne({_id: device.familyId})])
    if (!child || !family) {
        // The claim above already activated the device: remove it again so no orphaned active device
        // is left behind when the child or family disappeared between creation and pairing.
        await db.devices.deleteOne({_id: device._id})
        throw createError({statusCode: 410, statusMessage: "The child for this device no longer exists"})
    }
    await recordEvent(device.familyId, device.childId, {type: "device_paired", deviceId: device._id, data: {name: device.name, platform: device.platform, model: body.model}})
    await addNotification(device.familyId, {type: "device_paired", title: "Device paired", message: `${device.name} is now protected by Saidatela.`, childId: device.childId, deviceId: device._id})
    logger.info("Device.pair", `Device ${device._id.toHexString()}`, body.platform, body.model ?? "")
    const state = await buildDeviceState(claimed as typeof device, child as ChildDocument & {_id: typeof device._id}, family as FamilyDocument)
    setResponseStatus(event, 201)
    const response: DevicePairResponse = {deviceToken: token, state}
    return response
})
