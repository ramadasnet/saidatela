// Return the signed in parent, or null when there is no valid session.
import {getCurrentUser, requireAuth, serializeUser} from "../domain/auth/session"

export default defineEventHandler(async (event) => {
    const user = await getCurrentUser(event)
    if (!user) {
        return {user: null}
    }
    return {user: serializeUser(await requireAuth(event))}
})
