// Rename a device or move it to another child of the family.
import {z} from "zod"
import {collections} from "../../../data/collections"
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {enqueueCommand} from "../../../domain/devices/commands"
import {serializeDevice} from "../../../domain/devices/serialize"
import {assertCanAddDevice} from "../../../domain/family/entitlement"
import logger from "../../../utils/logger"
import {parseObjectId} from "../../../utils/object-id"

const bodySchema = z.object({
    name: z.string().trim().min(1).max(60).optional(),
    childId: z.string().optional()
})

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const device = await requireFamilyDevice(event, family._id)
    const body = await readValidatedBody(event, bodySchema.parse)
    const db = await collections()
    const update: Record<string, unknown> = {updatedAt: new Date()}
    if (body.name) {
        update.name = body.name
    }
    if (body.childId && body.childId !== device.childId.toHexString()) {
        const childId = parseObjectId(body.childId, "child")
        const child = await db.children.findOne({_id: childId, familyId: family._id})
        if (!child) {
            throw createError({statusCode: 404, statusMessage: "Child not found"})
        }
        await assertCanAddDevice(family, childId)
        update.childId = childId
    }
    await db.devices.updateOne({_id: device._id}, {$set: update})
    logger.info("Devices.update", `Device ${device._id.toHexString()}`, `User ${user._id.toHexString()}`, Object.keys(update).join(", "))
    const updated = {...device, ...update} as typeof device
    if (device.status === "active") {
        event.waitUntil(enqueueCommand(updated, "sync"))
    }
    return serializeDevice(updated)
})
