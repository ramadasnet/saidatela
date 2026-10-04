// MCP clients open GET for a server-sent stream. This server is stateless and only accepts POST.
import {requireMcp} from "../domain/mcp/auth"

export default defineEventHandler(async (event) => {
    await requireMcp(event)
    setResponseHeader(event, "Allow", "POST")
    throw createError({statusCode: 405, statusMessage: "MCP uses POST"})
})
