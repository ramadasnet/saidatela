// Delete a child or device together with everything scoped to it, so removals and limit
// rollbacks never orphan dependent records. Used by the deletion endpoints and by the
// entitlement enforcement in domain/family/entitlement.
import type {ObjectId} from "mongodb"
import {collections} from "../../data/collections"

// Deletes a device and its commands and one-time codes.
export async function deleteDeviceRecords(deviceId: ObjectId): Promise<void> {
    const db = await collections()
    await Promise.all([db.devices.deleteOne({_id: deviceId}), db.deviceCommands.deleteMany({deviceId}), db.deactivationCodes.deleteMany({deviceId})])
}

// Deletes a child together with its devices, usage, commands, events, requests and
// notifications. Returns how many devices were removed (for logging).
export async function deleteChildRecords(childId: ObjectId): Promise<number> {
    const db = await collections()
    const devices = await db.devices.find({childId}).project<{_id: ObjectId}>({_id: 1}).toArray()
    const deviceIds = devices.map((device) => device._id)
    await Promise.all([
        db.devices.deleteMany({childId}),
        db.usageDays.deleteMany({childId}),
        db.events.deleteMany({childId}),
        // Child-scoped records of other collections must not be orphaned by the delete.
        db.timeRequests.deleteMany({childId}),
        db.notifications.deleteMany({childId}),
        db.deviceCommands.deleteMany({deviceId: {$in: deviceIds}}),
        db.deactivationCodes.deleteMany({deviceId: {$in: deviceIds}}),
        db.children.deleteOne({_id: childId})
    ])
    return deviceIds.length
}
