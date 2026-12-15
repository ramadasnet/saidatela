// Update the family name, timezone, timeline retention and AI advice toggle.
import {z} from "zod"
import {isValidTimezone} from "~~/shared/time"
import {timelineRetentionOptions, type TimelineRetentionDays} from "~~/shared/types/domain"
import {requireAuth} from "../../domain/auth/session"
import {updateFamilyDetails} from "../../domain/family/manage"

const bodySchema = z.object({
    name: z.string().trim().min(1).max(80).optional(),
    timezone: z.string().refine(isValidTimezone, "Unknown timezone").optional(),
    timelineRetentionDays: z
        .number()
        .int()
        .refine((value): value is TimelineRetentionDays => timelineRetentionOptions.includes(value as TimelineRetentionDays), "Unsupported timeline retention")
        .optional(),
    aiAdvice: z.boolean().optional()
})

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    return updateFamilyDetails(context, body)
})
