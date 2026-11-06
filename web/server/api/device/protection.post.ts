// Report a protection change decided on the device (guardian code unlock, or re-enabling).
import {z} from "zod"
import {requireDevice} from "../../domain/devices/auth"
import {disableProtection, enableProtection} from "../../domain/devices/protection"
import {serializeProtection} from "../../domain/devices/serialize"

const bodySchema = z.discriminatedUnion("active", [z.object({active: z.literal(false), method: z.literal("code"), reactivateAfterMinutes: z.number().int().positive()}), z.object({active: z.literal(true), method: z.enum(["auto", "manual"])})])

export default defineEventHandler(async (event) => {
    const {device} = await requireDevice(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const protection = body.active ? await enableProtection(device, body.method) : await disableProtection(device, body.reactivateAfterMinutes)
    return {protection: serializeProtection(protection)}
})
