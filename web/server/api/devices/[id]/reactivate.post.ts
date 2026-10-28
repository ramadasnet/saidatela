// Resume the protection of a device from the dashboard.
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {reactivateDevice} from "../../../domain/devices/manage"

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const device = await requireFamilyDevice(event, context.family._id)
    return reactivateDevice(event, context, device)
})
