// Register a new child with the default screen time configuration.
import {z} from "zod"
import {requireAuth} from "../../domain/auth/session"
import {createChildEntry} from "../../domain/children/manage"

const bodySchema = z.object({
    name: z.string().trim().min(1).max(60),
    age: z.number().int().min(1).max(25).optional(),
    color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .default("#2f5bea")
})

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const child = await createChildEntry(context, body)
    setResponseStatus(event, 201)
    return child
})
