// There is no MCP session to terminate. Requests carry the parent session on every call.
import {requireMcp} from "../domain/mcp/auth"

export default defineEventHandler(async (event) => {
    await requireMcp(event)
    setResponseHeader(event, "Allow", "POST")
    throw createError({statusCode: 405, statusMessage: "MCP uses POST"})
})
