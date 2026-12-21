// Dashboard notifications for the family, newest first; `before` and `beforeId` (createdAt and id of the last item) load older ones, `unread` lists only unread ones.
import {z} from "zod"
import {requireAuth} from "../../domain/auth/session"
import {listFamilyNotifications} from "../../domain/notifications/notify"

const querySchema = z.object({
    before: z.iso.datetime().optional(),
    beforeId: z.string().min(1).max(100).optional(),
    unread: z.enum(["true", "false"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50)
})

export default defineEventHandler(async (event) => {
    const {user, family} = await requireAuth(event)
    const query = await getValidatedQuery(event, querySchema.parse)
    return listFamilyNotifications(family, undefined, {limit: query.limit, before: query.before ? new Date(query.before) : undefined, beforeId: query.beforeId, unreadOnly: query.unread === "true", level: user.preferences?.notificationLevel})
})
