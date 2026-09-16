// Return the family of the signed in parent with members, invites and plan limits.
import {requireAuth} from "../../domain/auth/session"
import {serializeFamily} from "../../domain/family/serialize"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    return serializeFamily(family)
})
