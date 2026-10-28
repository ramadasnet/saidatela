// Unlink and delete a device. The app notices on its next request (401) and removes its protections.
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {removeDevice} from "../../../domain/devices/manage"

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const device = await requireFamilyDevice(event, context.family._id)
    await removeDevice(event, context, device)
    return {ok: true}
})
