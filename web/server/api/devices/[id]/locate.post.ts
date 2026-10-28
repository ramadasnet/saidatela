// Ask a device to report its current location.
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {requestDeviceLocation} from "../../../domain/devices/manage"

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const device = await requireFamilyDevice(event, context.family._id)
    return requestDeviceLocation(context, device)
})
