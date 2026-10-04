// Issue an assistant session. It authenticates only POST /api/mcp, and disabling MCP revokes it.
import {issueAssistantSession, requireAuth} from "../../domain/auth/session"
import {getSettings} from "../../utils/settings"
import logger from "../../utils/logger"

export default defineEventHandler(async (event) => {
    const {user} = await requireAuth(event)
    const session = await issueAssistantSession(user._id)
    logger.info("Account.agentSession", `User ${user._id.toHexString()}`)
    return {token: session.token, expiresAt: session.expiresAt.toISOString(), endpoint: `${getSettings().app.url}/api/mcp`}
})
