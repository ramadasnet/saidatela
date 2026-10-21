// Cancel a pending invitation.
import {deleteFamilyInvite} from "../../../data/records"
import {requireOwner} from "../../../domain/auth/session"
import {routeId} from "../../../utils/object-id"

export default defineEventHandler(async (event) => {
    const {family} = await requireOwner(event)
    const deleted = await deleteFamilyInvite(routeId(event, "id", "invite"), family._id)
    if (!deleted) {
        throw createError({statusCode: 404, statusMessage: "Invitation not found"})
    }
    return {ok: true}
})
