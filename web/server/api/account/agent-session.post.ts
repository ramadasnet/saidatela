// Issue an assistant session. It authenticates only POST /api/mcp, and disabling MCP revokes it.
import {isMcpEnabled} from "../../domain/account/preferences"
import {issueSession, requireAuth} from "../../domain/auth/session"
import {getSettings} from "../../utils/settings"
import logger from "../../utils/logger"

export default defineEventHandler(async (event) => {
    const {user} = await requireAuth(event)
    if (!isMcpEnabled(user)) {
        throw createError({statusCode: 403, statusMessage: "Enable MCP in account preferences before connecting an assistant."})
    }
    const session = await issueSession(user._id, "mcp")
    logger.info("Account.agentSession", `User ${user._id.toHexString()}`)
    return {token: session.token, expiresAt: session.expiresAt.toISOString(), endpoint: `${getSettings().app.url}/api/mcp`}
})
