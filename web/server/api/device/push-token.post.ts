// Update the push registration token of a device.
import {z} from "zod"
import {updateDevice} from "../../data/records"
import {requireDevice} from "../../domain/devices/auth"

const bodySchema = z.object({token: z.string().min(1).max(4096), provider: z.string().max(20).default("fcm")})

export default defineEventHandler(async (event) => {
    const {device} = await requireDevice(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    await updateDevice(device._id, {pushToken: body.token, pushProvider: body.provider, updatedAt: new Date()})
    return {ok: true}
})
