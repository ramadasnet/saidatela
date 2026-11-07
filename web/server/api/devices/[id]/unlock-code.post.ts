// Show the current guardian code of a device: the parent types it on the device to pause protection, even offline.
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {createUnlockCode} from "../../../domain/devices/manage"

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const device = await requireFamilyDevice(event, context.family._id)
    return createUnlockCode(event, context, device)
})
