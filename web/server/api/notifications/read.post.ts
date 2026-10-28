// Mark all notifications of the family as read.
import {requireAuth} from "../../domain/auth/session"
import {markFamilyNotificationsRead} from "../../domain/notifications/notify"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    await markFamilyNotificationsRead(family._id)
    return {ok: true}
})
