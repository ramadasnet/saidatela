// Start the staff Google sign-in.
import {defineEventHandler, sendRedirect} from "h3"
import {AdminLoginError, beginAdminLogin} from "../../utils/auth"

export default defineEventHandler(async (event) => {
    try {
        return sendRedirect(event, await beginAdminLogin(event))
    } catch (error) {
        return sendRedirect(event, `/login?error=${error instanceof AdminLoginError ? error.code : "failed"}`)
    }
})
