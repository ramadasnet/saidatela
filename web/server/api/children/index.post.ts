// Register a new child with the default screen time configuration.
import {z} from "zod"
import {isValidBirthMonth} from "~~/shared/screen-time"
import {localDate} from "~~/shared/time"
import {requireAuth} from "../../domain/auth/session"
import {createChildEntry} from "../../domain/children/manage"

const baseBodySchema = z.object({
    name: z.string().trim().min(1).max(60),
    birthYear: z.number().int().optional(),
    birthMonth: z.number().int().min(1).max(12).optional(),
    color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .default("#2f5bea")
})

function bodySchema(today: string) {
    return baseBodySchema.refine(
        (data) => {
            if (data.birthYear === undefined && data.birthMonth === undefined) {
                return true
            }
            if (data.birthYear === undefined || data.birthMonth === undefined) {
                return false
            }
            return isValidBirthMonth(data.birthYear, data.birthMonth, today)
        },
        {message: "Provide both birth month and birth year within the last 25 years"}
    )
}

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const today = localDate(new Date(), context.family.timezone)
    const body = await readValidatedBody(event, bodySchema(today).parse)
    const child = await createChildEntry(context, body)
    setResponseStatus(event, 201)
    return child
})
