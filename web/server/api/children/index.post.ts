// Register a new child with the default screen time configuration.
import {z} from "zod"
import {requireAuth} from "../../domain/auth/session"
import {createChildEntry} from "../../domain/children/manage"

const bodySchema = z
    .object({
        name: z.string().trim().min(1).max(60),
        birthYear: z.number().int().optional(),
        birthMonth: z.number().int().min(1).max(12).optional(),
        color: z
            .string()
            .regex(/^#[0-9a-fA-F]{6}$/)
            .default("#2f5bea")
    })
    .refine(
        (data) => {
            if (data.birthYear === undefined && data.birthMonth === undefined) {
                return true
            }
            if (data.birthYear === undefined || data.birthMonth === undefined) {
                return false
            }
            const now = new Date()
            const year = now.getUTCFullYear()
            const month = now.getUTCMonth() + 1
            return data.birthYear >= year - 25 && (data.birthYear < year || (data.birthYear === year && data.birthMonth <= month))
        },
        {message: "Provide both birth month and birth year within the last 25 years"}
    )

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const child = await createChildEntry(context, body)
    setResponseStatus(event, 201)
    return child
})
