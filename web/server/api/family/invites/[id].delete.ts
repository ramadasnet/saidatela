// Cancel a pending invitation.
import {collections} from "../../../data/collections"
import {requireOwner} from "../../../domain/auth/session"
import {routeObjectId} from "../../../utils/object-id"

export default defineEventHandler(async (event) => {
    const {family} = await requireOwner(event)
    const db = await collections()
    const result = await db.familyInvites.deleteOne({_id: routeObjectId(event, "id", "invite"), familyId: family._id})
    if (!result.deletedCount) {
        throw createError({statusCode: 404, statusMessage: "Invitation not found"})
    }
    return {ok: true}
})
