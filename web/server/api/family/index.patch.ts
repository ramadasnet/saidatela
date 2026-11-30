// Update the family name, timezone and AI advice toggle.
import {z} from "zod"
import {isValidTimezone} from "~~/shared/time"
import {requireAuth} from "../../domain/auth/session"
import {updateFamilyDetails} from "../../domain/family/manage"

const bodySchema = z.object({
    name: z.string().trim().min(1).max(80).optional(),
    timezone: z.string().refine(isValidTimezone, "Unknown timezone").optional(),
    aiAdvice: z.boolean().optional()
})

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    return updateFamilyDetails(context, body)
})
