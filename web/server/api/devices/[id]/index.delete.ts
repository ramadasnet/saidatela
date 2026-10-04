// Unlink and delete a device. The app notices on its next request (401) and removes its protections.
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {deleteDeviceRecords} from "../../../domain/children/remove"
import {pushToDevice} from "../../../domain/devices/push"
import {recordEvent} from "../../../domain/events/record"
import logger from "../../../utils/logger"

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const device = await requireFamilyDevice(event, family._id)
    await deleteDeviceRecords(device._id)
    if (device.status === "active") {
        await recordEvent(family._id, device.childId, {type: "device_removed", deviceId: device._id, data: {name: device.name, by: user.displayName || user.email}})
        // Wake the app so it discovers the 401 quickly.
        event.waitUntil(pushToDevice(device, {type: "sync"}))
    }
    logger.info("Devices.delete", `Device ${device._id.toHexString()}`, `User ${user._id.toHexString()}`)
    return {ok: true}
})
