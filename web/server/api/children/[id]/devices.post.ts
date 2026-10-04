// Register a device for a child and return its pairing code and QR.
import {ObjectId} from "mongodb"
import {z} from "zod"
import type {DeviceDocument} from "~~/shared/types/domain"
import {collections} from "../../../data/collections"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {issuePairingCode} from "../../../domain/devices/pairing"
import {serializeDevice} from "../../../domain/devices/serialize"
import {assertCanAddDevice, enforceDeviceLimit} from "../../../domain/family/entitlement"
import logger from "../../../utils/logger"

const bodySchema = z.object({
    name: z.string().trim().min(1).max(60),
    platform: z.enum(["android", "ios"])
})

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const child = await requireChild(event, family._id)
    const body = await readValidatedBody(event, bodySchema.parse)
    await assertCanAddDevice(family, child._id)
    const now = new Date()
    const db = await collections()
    const device: DeviceDocument & {_id: ObjectId} = {
        _id: new ObjectId(),
        familyId: family._id,
        childId: child._id,
        name: body.name,
        platform: body.platform,
        status: "pending",
        protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
        pinConfigured: false,
        apps: [],
        createdAt: now,
        updatedAt: now
    }
    await db.devices.insertOne(device)
    // The pre-check cannot see concurrent creates: re-check after the insert and roll back the
    // excess so the plan limit holds even under a race.
    await enforceDeviceLimit(family, child._id, device._id)
    const pairing = await issuePairingCode(device._id)
    logger.info("Devices.create", `Device ${device._id.toHexString()}`, `Child ${child._id.toHexString()}`, `User ${user._id.toHexString()}`, body.platform)
    setResponseStatus(event, 201)
    return serializeDevice(device, pairing)
})
