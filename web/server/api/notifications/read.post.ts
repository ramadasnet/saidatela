// Mark the notifications of the family as read: all of them, or only the given ids (the ones the bell menu showed).
import {z} from "zod"
import {requireAuth} from "../../domain/auth/session"
import {markFamilyNotificationsRead} from "../../domain/notifications/notify"

const bodySchema = z.object({ids: z.array(z.string().min(1).max(100)).max(50).optional()}).optional()

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    await markFamilyNotificationsRead(family._id, body?.ids)
    return {ok: true}
})
