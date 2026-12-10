// Update a child's name, color or any section of its configuration, then notify the child's devices.
import {z} from "zod"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {childConfigPatchSchema} from "../../../domain/children/config"
import {updateChildEntry} from "../../../domain/children/manage"

const bodySchema = z
    .object({
        name: z.string().trim().min(1).max(60).optional(),
        birthYear: z.number().int().nullable().optional(),
        birthMonth: z.number().int().min(1).max(12).nullable().optional(),
        color: z
            .string()
            .regex(/^#[0-9a-fA-F]{6}$/)
            .optional(),
        config: childConfigPatchSchema.optional()
    })
    .refine(
        (data) => {
            if (data.birthYear === undefined && data.birthMonth === undefined) {
                return true
            }
            if (data.birthYear === null && data.birthMonth === null) {
                return true
            }
            if (typeof data.birthYear !== "number" || typeof data.birthMonth !== "number") {
                return false
            }
            const now = new Date()
            const year = now.getUTCFullYear()
            const month = now.getUTCMonth() + 1
            return data.birthYear >= year - 25 && (data.birthYear < year || (data.birthYear === year && data.birthMonth <= month))
        },
        {message: "Provide both birth month and birth year within the last 25 years, or clear both"}
    )

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const child = await requireChild(event, context.family._id)
    const body = await readValidatedBody(event, bodySchema.parse)
    return updateChildEntry(event, context, child, body)
})
