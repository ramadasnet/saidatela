// Remove a linked parent from the family.
import {requireOwner} from "../../../domain/auth/session"
import {removeMember} from "../../../domain/family/account"
import {routeObjectId} from "../../../utils/object-id"

export default defineEventHandler(async (event) => {
    const {family} = await requireOwner(event)
    await removeMember(family, routeObjectId(event, "id", "member"))
    return {ok: true}
})
