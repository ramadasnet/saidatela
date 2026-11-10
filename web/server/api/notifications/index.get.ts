// Dashboard notifications for the family, newest first; `before` (the createdAt of the last item) loads older ones.
import {z} from "zod"
import {requireAuth} from "../../domain/auth/session"
import {listFamilyNotifications} from "../../domain/notifications/notify"

const querySchema = z.object({
    before: z.iso.datetime().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50)
})

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const query = await getValidatedQuery(event, querySchema.parse)
    return listFamilyNotifications(family, undefined, {limit: query.limit, before: query.before ? new Date(query.before) : undefined})
})
