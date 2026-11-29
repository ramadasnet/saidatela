// Google redirects here; failures land on the login page with an error code instead of a raw error page.
import {defineEventHandler, sendRedirect} from "h3"
import logger from "../../../../web/server/utils/logger"
import {AdminLoginError, finishAdminLogin} from "../../utils/auth"

export default defineEventHandler(async (event) => {
    try {
        await finishAdminLogin(event)
        return sendRedirect(event, "/")
    } catch (error) {
        const code = error instanceof AdminLoginError ? error.code : "failed"
        if (code === "failed") {
            logger.error("Admin.login", error)
        }
        return sendRedirect(event, `/login?error=${code}`)
    }
})
