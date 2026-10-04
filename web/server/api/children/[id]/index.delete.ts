// Delete a child together with its devices, usage, commands, events, requests and notifications.
import type {ObjectId} from "mongodb"
import {collections} from "../../../data/collections"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import logger from "../../../utils/logger"

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const child = await requireChild(event, family._id)
    const db = await collections()
    const devices = await db.devices.find({childId: child._id}).project<{_id: ObjectId}>({_id: 1}).toArray()
    const deviceIds = devices.map((device) => device._id)
    await Promise.all([
        db.devices.deleteMany({childId: child._id}),
        db.usageDays.deleteMany({childId: child._id}),
        db.events.deleteMany({childId: child._id}),
        // Child-scoped records of other collections must not be orphaned by the delete.
        db.timeRequests.deleteMany({childId: child._id}),
        db.notifications.deleteMany({childId: child._id}),
        db.deviceCommands.deleteMany({deviceId: {$in: deviceIds}}),
        db.deactivationCodes.deleteMany({deviceId: {$in: deviceIds}}),
        db.children.deleteOne({_id: child._id})
    ])
    logger.info("Children.delete", `Child ${child._id.toHexString()}`, `User ${user._id.toHexString()}`, `${deviceIds.length} devices removed`)
    return {ok: true}
})
