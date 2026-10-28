// Rename a device or move it to another child of the family.
import {z} from "zod"
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {updateDeviceDetails} from "../../../domain/devices/manage"
import {parseId} from "../../../utils/object-id"

const bodySchema = z.object({
    name: z.string().trim().min(1).max(60).optional(),
    childId: z.string().optional()
})

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const device = await requireFamilyDevice(event, context.family._id)
    const body = await readValidatedBody(event, bodySchema.parse)
    return updateDeviceDetails(event, context, device, {name: body.name, childId: body.childId ? parseId(body.childId, "child") : undefined})
})
