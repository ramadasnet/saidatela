// Remove a linked parent from the family.
import {requireOwner} from "../../../domain/auth/session"
import {removeMember} from "../../../domain/family/account"
import {routeId} from "../../../utils/object-id"

export default defineEventHandler(async (event) => {
    const {family} = await requireOwner(event)
    await removeMember(family, routeId(event, "id", "member"))
    return {ok: true}
})
