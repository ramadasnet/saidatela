// Mark all notifications of the family as read.
import {markNotificationsRead} from "../../data/records"
import {requireAuth} from "../../domain/auth/session"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    await markNotificationsRead(family._id, new Date())
    return {ok: true}
})
