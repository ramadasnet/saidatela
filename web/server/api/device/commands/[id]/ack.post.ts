// Acknowledge a command handled by the device.
import {z} from "zod"
import {requireDevice} from "../../../../domain/devices/auth"
import {acknowledgeCommand} from "../../../../domain/devices/commands"
import {routeId} from "../../../../utils/object-id"
import {localizedError} from "../../../../utils/i18n"

const bodySchema = z.object({result: z.enum(["ok", "failed"]).default("ok"), error: z.string().max(500).optional()})

export default defineEventHandler(async (event) => {
    const {device} = await requireDevice(event)
    const body = await readValidatedBody(event, (value) => bodySchema.parse(value ?? {}))
    const found = await acknowledgeCommand(device._id, routeId(event, "id", "command"), body.result, body.error)
    if (!found) {
        throw localizedError(404, "server.errors.commandNotFound")
    }
    return {ok: true}
})
