// There is no MCP transport session to terminate; connections are revoked on the account page or via RFC 7009.
import {requireMcp} from "../domain/mcp/auth"

export default defineEventHandler(async (event) => {
    await requireMcp(event)
    setResponseHeader(event, "Allow", "POST")
    throw createError({statusCode: 405, statusMessage: "MCP uses POST"})
})
