// Update the family name and timezone.
import {z} from "zod"
import {isValidTimezone} from "~~/shared/time"
import {updateFamily} from "../../data/records"
import {requireAuth} from "../../domain/auth/session"
import {serializeFamily} from "../../domain/family/serialize"
import logger from "../../utils/logger"

const bodySchema = z.object({
    name: z.string().trim().min(1).max(80).optional(),
    timezone: z.string().refine(isValidTimezone, "Unknown timezone").optional()
})

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    await updateFamily(family._id, {...body, updatedAt: new Date()})
    logger.info("Family.update", `Family ${family._id}`, `User ${user._id}`, Object.keys(body).join(", "))
    return serializeFamily({...family, ...body})
})
