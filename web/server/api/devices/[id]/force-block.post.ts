// Force-block or unblock a paired device immediately from the dashboard.
import {z} from "zod"
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {setDeviceForceBlock} from "../../../domain/devices/manage"

const schema = z.object({blocked: z.boolean()})

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const device = await requireFamilyDevice(event, context.family._id)
    const {blocked} = await readValidatedBody(event, schema.parse)
    return setDeviceForceBlock(event, context, device, blocked)
})
