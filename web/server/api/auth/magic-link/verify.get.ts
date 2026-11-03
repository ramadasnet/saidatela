// Exchange a magic link token for a session and redirect to the dashboard.
import {verifyMagicLink} from "../../../domain/auth/magic-link"
import {errorText, tr} from "../../../utils/i18n"

export default defineEventHandler(async (event) => {
    const token = getQuery(event).token
    if (typeof token !== "string" || !token) {
        return sendRedirect(event, `/login?error=${encodeURIComponent(tr("server.errors.missingLoginToken"))}`)
    }
    try {
        return sendRedirect(event, await verifyMagicLink(event, token))
    } catch (error) {
        return sendRedirect(event, `/login?error=${encodeURIComponent(errorText(error, "server.errors.loginFailed"))}`)
    }
})
