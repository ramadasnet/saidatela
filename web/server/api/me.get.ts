// Return the signed in parent, or null when there is no valid session.
import {getAuthContext, serializeUser} from "../domain/auth/session"

export default defineEventHandler(async (event) => {
    const context = await getAuthContext(event)
    return {user: context ? serializeUser(context) : null}
})
