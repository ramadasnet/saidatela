// Return the signed-in parent's account preferences and MCP connections.
import {serializeAccount} from "../../domain/account/preferences"
import {requireAuth} from "../../domain/auth/session"
import {listMcpConnections} from "../../domain/mcp/auth"

export default defineEventHandler(async (event) => {
    const {user, family} = await requireAuth(event)
    return serializeAccount(user, family, await listMcpConnections(user._id))
})
