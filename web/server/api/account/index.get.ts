// Return the signed-in parent's account preferences.
import {serializeAccount} from "../../domain/account/preferences"
import {requireAuth} from "../../domain/auth/session"

export default defineEventHandler(async (event) => {
    const {user, family} = await requireAuth(event)
    return serializeAccount(user, family)
})
