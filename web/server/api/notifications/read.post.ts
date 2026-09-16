// Mark all notifications of the family as read.
import {collections} from "../../data/collections"
import {requireAuth} from "../../domain/auth/session"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const db = await collections()
    await db.notifications.updateMany({familyId: family._id, readAt: {$exists: false}}, {$set: {readAt: new Date()}})
    return {ok: true}
})
