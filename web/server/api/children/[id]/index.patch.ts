// Update a child's name, color or any section of its configuration, then notify the child's devices.
import {z} from "zod"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {childConfigPatchSchema} from "../../../domain/children/config"
import {updateChildEntry} from "../../../domain/children/manage"

const bodySchema = z.object({
    name: z.string().trim().min(1).max(60).optional(),
    age: z.number().int().min(1).max(25).nullable().optional(),
    color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
    config: childConfigPatchSchema.optional()
})

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const child = await requireChild(event, context.family._id)
    const body = await readValidatedBody(event, bodySchema.parse)
    return updateChildEntry(event, context, child, body)
})
