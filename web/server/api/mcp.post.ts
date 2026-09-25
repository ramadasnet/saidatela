// Model Context Protocol endpoint. Authenticated with the parent session and refused unless MCP is enabled.
import {requireMcp} from "../domain/mcp/auth"
import {handleMcpBody} from "../domain/mcp/protocol"
import {callMcpTool, mcpTools} from "../domain/mcp/tools"

export default defineEventHandler(async (event) => {
    const context = await requireMcp(event)
    const contentType = getHeader(event, "content-type") ?? ""
    if (!contentType.includes("application/json")) {
        throw createError({statusCode: 415, statusMessage: "Content-Type must be application/json"})
    }
    let body: unknown
    try {
        body = await readBody(event)
    } catch {
        setResponseStatus(event, 400)
        return {jsonrpc: "2.0", id: null, error: {code: -32700, message: "Parse error"}}
    }
    const response = await handleMcpBody(body, mcpTools, (name, args) => callMcpTool(context, name, args))
    if (response === null) {
        setResponseStatus(event, 202)
        return null
    }
    return response
})
