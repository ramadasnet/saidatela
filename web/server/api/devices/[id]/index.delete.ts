// Unlink and delete a device. The app notices on its next request (401) and removes its protections.
import {collections} from "../../../data/collections"
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {pushToDevice} from "../../../domain/devices/push"
import {recordEvent} from "../../../domain/events/record"
import logger from "../../../utils/logger"

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const device = await requireFamilyDevice(event, family._id)
    const db = await collections()
    await Promise.all([db.devices.deleteOne({_id: device._id}), db.deviceCommands.deleteMany({deviceId: device._id}), db.deactivationCodes.deleteMany({deviceId: device._id})])
    if (device.status === "active") {
        await recordEvent(family._id, device.childId, {type: "device_removed", deviceId: device._id, data: {name: device.name, by: user.displayName || user.email}})
        // Wake the app so it discovers the 401 quickly.
        event.waitUntil(pushToDevice(device, {type: "sync"}))
    }
    logger.info("Devices.delete", `Device ${device._id.toHexString()}`, `User ${user._id.toHexString()}`)
    return {ok: true}
})
