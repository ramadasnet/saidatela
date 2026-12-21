// Mark the guardian's visible family notifications as read, optionally limited to the given ids.
import {z} from "zod"
import {requireAuth} from "../../domain/auth/session"
import {markFamilyNotificationsRead} from "../../domain/notifications/notify"

const bodySchema = z.object({ids: z.array(z.string().min(1).max(100)).max(50).optional()}).optional()

export default defineEventHandler(async (event) => {
    const {user, family} = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    await markFamilyNotificationsRead(family._id, body?.ids, user.preferences?.notificationLevel)
    return {ok: true}
})
