// Update a child's name, color or any section of its configuration, then notify the child's devices.
import {z} from "zod"
import {isValidBirthMonth} from "~~/shared/screen-time"
import {localDate} from "~~/shared/time"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {childConfigPatchSchema} from "../../../domain/children/config"
import {updateChildEntry} from "../../../domain/children/manage"

const baseBodySchema = z.object({
    name: z.string().trim().min(1).max(60).optional(),
    birthYear: z.number().int().nullable().optional(),
    birthMonth: z.number().int().min(1).max(12).nullable().optional(),
    color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
    config: childConfigPatchSchema.optional()
})

// `stored` is the child's current birthday: resending it unchanged is always accepted, even once it has
// aged out of the rolling 25-year window, so renaming or recoloring such a child keeps working.
function bodySchema(today: string, stored: {birthYear?: number; birthMonth?: number}) {
    return baseBodySchema.refine(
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
            if (data.birthYear === stored.birthYear && data.birthMonth === stored.birthMonth) {
                return true
            }
            return isValidBirthMonth(data.birthYear, data.birthMonth, today)
        },
        {message: "Provide both birth month and birth year within the last 25 years, or clear both"}
    )
}

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const child = await requireChild(event, context.family._id)
    const today = localDate(new Date(), context.family.timezone)
    const body = await readValidatedBody(event, bodySchema(today, child).parse)
    return updateChildEntry(event, context, child, body)
})
