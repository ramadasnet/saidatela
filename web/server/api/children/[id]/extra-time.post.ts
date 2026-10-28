// Grant extra screen time for today and notify the child's devices.
import {z} from "zod"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {grantExtraTime} from "../../../domain/children/manage"

const bodySchema = z.object({minutes: z.number().int().positive()})

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const child = await requireChild(event, context.family._id)
    const body = await readValidatedBody(event, bodySchema.parse)
    return grantExtraTime(event, context, child, body.minutes)
})
