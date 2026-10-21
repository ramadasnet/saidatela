// Ask a device to report its current location.
import {updateDevice} from "../../../data/records"
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {enqueueCommand} from "../../../domain/devices/commands"
import {serializeDevice} from "../../../domain/devices/serialize"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const device = await requireFamilyDevice(event, family._id)
    if (device.status !== "active") {
        throw createError({statusCode: 409, statusMessage: "This device has not been paired yet"})
    }
    const now = new Date()
    await updateDevice(device._id, {locationRequestedAt: now})
    await enqueueCommand(device, "locate")
    return serializeDevice({...device, locationRequestedAt: now})
})
