// Describe a pending MCP consent request to the signed-in parent (consent page).
import {requireAuth} from "../../../domain/auth/session"
import {describeAuthorization} from "../../../domain/mcp/oauth"

export default defineEventHandler(async (event) => {
    const {user, family} = await requireAuth(event)
    return describeAuthorization(getRouterParam(event, "token") ?? "", user, family)
})
