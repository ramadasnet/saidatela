// Cancel a pending invitation.
import {requireOwner} from "../../../domain/auth/session"
import {cancelFamilyInvite} from "../../../domain/family/manage"
import {routeId} from "../../../utils/object-id"

export default defineEventHandler(async (event) => {
    const context = await requireOwner(event)
    await cancelFamilyInvite(context, routeId(event, "id", "invite"))
    return {ok: true}
})
