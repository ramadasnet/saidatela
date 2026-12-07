// Link a child app installation to a pending device using the pairing code.
import {z} from "zod"
import type {DevicePairResponse} from "~~/shared/types/api"
import {deleteDevice, getChild, getFamily, updateDevice} from "../../data/records"
import {findDeviceByPairingCode} from "../../domain/devices/pairing"
import {createReviewDevice} from "../../domain/family/review"
import {buildDeviceState} from "../../domain/devices/state"
import {recordEvent} from "../../domain/events/record"
import {addNotification} from "../../domain/notifications/notify"
import {generateOpaqueToken, hashSecret, normalizeShortCode} from "../../utils/codes"
import logger from "../../utils/logger"
import {enforceRateLimit} from "../../utils/rate-limit"
import {getSettings} from "../../utils/settings"
import {localizedError} from "../../utils/i18n"

const bodySchema = z.object({
    code: z.string().min(6).max(20),
    platform: z.enum(["android", "ios", "windows", "macos"]),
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
    // The app store review code pairs a fresh device of the review family, any other code a pending device.
    const device = (await createReviewDevice(code, body)) ?? (await findDeviceByPairingCode(code))
    if (!device) {
        logger.warn("Device.pair", "Invalid or expired pairing code")
        throw localizedError(403, "server.errors.pairingCodeInvalid")
    }
    if (device.platform !== body.platform) {
        throw localizedError(400, "server.errors.wrongPlatform", {platform: device.platform})
    }
    const token = generateOpaqueToken(48)
    const now = new Date()
    // Atomically claim the device so a code can only be consumed once.
    const claimed = await updateDevice(
        device._id,
        {
            status: "active",
            tokenHash: hashSecret(token),
            model: body.model ?? null,
            osVersion: body.osVersion ?? null,
            appVersion: body.appVersion ?? null,
            pushToken: body.pushToken ?? null,
            pushProvider: body.pushToken ? "fcm" : null,
            lastSeenAt: now,
            pairedAt: now,
            updatedAt: now,
            pairingCodeHash: null,
            pairingCodeExpiresAt: null
        },
        "AND status = 'pending'"
    )
    if (!claimed.device) {
        throw localizedError(409, "server.errors.pairingCodeUsed")
    }
    const [child, family] = await Promise.all([getChild(device.childId), getFamily(device.familyId)])
    if (!child || !family) {
        // The claim above already activated the device: remove it again so no orphaned active device
        // is left behind when the child or family disappeared between creation and pairing.
        await deleteDevice(device._id)
        throw localizedError(410, "server.errors.childGone")
    }
    await recordEvent(device.familyId, device.childId, {type: "device_paired", deviceId: device._id, data: {name: device.name, platform: device.platform, model: body.model}})
    await addNotification(device.familyId, {
        type: "device_paired",
        title: "server.notifications.devicePaired.title",
        message: "server.notifications.devicePaired.messageWithChild",
        params: {device: device.name, child: child.name},
        childId: device.childId,
        deviceId: device._id
    })
    logger.info("Device.pair", `Device ${device._id}`, body.platform, body.model ?? "")
    const state = await buildDeviceState(claimed.device, child, family)
    setResponseStatus(event, 201)
    const response: DevicePairResponse = {deviceToken: token, state}
    return response
})
