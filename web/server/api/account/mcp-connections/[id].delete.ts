// Revoke one of the signed-in parent's MCP connections and return the updated account summary.
import {serializeAccount} from "../../../domain/account/preferences"
import {requireAuth} from "../../../domain/auth/session"
import {listMcpConnections, revokeMcpConnection} from "../../../domain/mcp/auth"

export default defineEventHandler(async (event) => {
    const {user, family} = await requireAuth(event)
    await revokeMcpConnection(user._id, getRouterParam(event, "id") ?? "")
    return serializeAccount(user, family, await listMcpConnections(user._id))
})
