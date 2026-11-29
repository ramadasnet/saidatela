// Revoke the parent's MCP connections.
import {defineEventHandler} from "h3"
import {routeUuid} from "../../../utils/store"
import {revokeUserMcpConnections} from "../../../utils/users"

export default defineEventHandler((event) => revokeUserMcpConnections(event, routeUuid(event, "id")))
