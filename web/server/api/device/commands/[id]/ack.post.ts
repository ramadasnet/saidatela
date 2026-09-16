// Acknowledge a command handled by the device.
import {z} from "zod"
import {requireDevice} from "../../../../domain/devices/auth"
import {acknowledgeCommand} from "../../../../domain/devices/commands"
import {routeObjectId} from "../../../../utils/object-id"

const bodySchema = z.object({result: z.enum(["ok", "failed"]).default("ok"), error: z.string().max(500).optional()})

export default defineEventHandler(async (event) => {
    const {device} = await requireDevice(event)
    const body = await readValidatedBody(event, (value) => bodySchema.parse(value ?? {}))
    const found = await acknowledgeCommand(device._id, routeObjectId(event, "id", "command"), body.result, body.error)
    if (!found) {
        throw createError({statusCode: 404, statusMessage: "Command not found"})
    }
    return {ok: true}
})
