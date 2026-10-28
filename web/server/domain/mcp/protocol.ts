// JSON-RPC dispatch for the stateless MCP endpoint.
import {z} from "zod"
import logger from "../../utils/logger"
import {McpRpcError, McpToolError} from "./errors"

// Media types are case-insensitive. A charset parameter does not change the type.
export function isJsonContentType(header: string | undefined): boolean {
    const mediaType = (header ?? "").split(";", 1)[0]?.trim().toLowerCase() ?? ""
    return mediaType === "application/json"
}

export const mcpProtocolVersions = ["2025-06-18", "2025-03-26", "2024-11-05"]
export const mcpProtocolVersion = "2025-06-18"

const jsonRpcId = z.union([z.string(), z.number(), z.null()])

const requestSchema = z.object({
    jsonrpc: z.literal("2.0"),
    id: jsonRpcId.optional(),
    method: z.string().min(1),
    params: z.unknown().optional()
})

export interface JsonRpcErrorBody {
    jsonrpc: "2.0"
    id: string | number | null
    error: {code: number; message: string}
}

export interface JsonRpcSuccessBody {
    jsonrpc: "2.0"
    id: string | number | null
    result: unknown
}

export type JsonRpcResponse = JsonRpcSuccessBody | JsonRpcErrorBody

export interface McpToolDefinition {
    name: string
    description: string
    inputSchema: Record<string, unknown>
    annotations?: {readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean}
}

export type McpCall = (name: string, args: Record<string, unknown>) => Promise<string>

const instructions =
    "Saidatela parental controls for the signed-in parent. The tools cover everything the parents dashboard can do: screen time and app usage answers, family and parent management (invites are owner only), children and their screen time rules, devices (pairing, location, protection pauses), extra-time requests, notifications and billing links (owner only). Identify children, devices and apps by the names shown in the parents dashboard; requests take the ids shown by list_time_requests. Screen time is the total across a child's devices. Blocking an app applies to every device of that child. Allowing all apps applies to one named device until the end of the family day; the daily screen time limit and allowed hours still apply."

// A JSON-RPC error object.
function rpcError(id: string | number | null, code: number, message: string): JsonRpcErrorBody {
    return {jsonrpc: "2.0", id, error: {code, message}}
}

// A JSON-RPC result object.
function rpcResult(id: string | number | null, result: unknown): JsonRpcSuccessBody {
    return {jsonrpc: "2.0", id, result}
}

// Pull an id off a value that failed schema validation, when one is present.
function idOf(message: unknown): string | number | null {
    if (!message || typeof message !== "object" || !("id" in message)) {
        return null
    }
    const id = message.id
    return typeof id === "string" || typeof id === "number" || id === null ? id : null
}

// Handle one JSON-RPC message. Notifications (no id) produce no response.
export async function handleMcpMessage(message: unknown, tools: McpToolDefinition[], callTool: McpCall): Promise<JsonRpcResponse | null> {
    const parsed = requestSchema.safeParse(message)
    if (!parsed.success) {
        return rpcError(idOf(message), -32600, "Invalid Request")
    }
    const request = parsed.data
    if (request.id === undefined) {
        return null
    }
    try {
        return rpcResult(request.id, await dispatch(request.method, request.params, tools, callTool))
    } catch (error: unknown) {
        if (error instanceof McpRpcError) {
            return rpcError(request.id, error.code, error.message)
        }
        logger.error("Mcp.dispatch", "Unexpected MCP failure", error)
        return rpcError(request.id, -32603, "Internal error")
    }
}

// Dispatch one message or a batch. Returns null when every message was a notification.
export async function handleMcpBody(body: unknown, tools: McpToolDefinition[], callTool: McpCall): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
    if (Array.isArray(body)) {
        if (body.length === 0) {
            return rpcError(null, -32600, "Invalid Request")
        }
        const responses: JsonRpcResponse[] = []
        for (const message of body) {
            const response = await handleMcpMessage(message, tools, callTool)
            if (response) {
                responses.push(response)
            }
        }
        return responses.length === 0 ? null : responses
    }
    return handleMcpMessage(body, tools, callTool)
}

// Route an MCP method to its result.
async function dispatch(method: string, params: unknown, tools: McpToolDefinition[], callTool: McpCall): Promise<unknown> {
    if (method === "initialize") {
        const requested = params && typeof params === "object" && "protocolVersion" in params && typeof params.protocolVersion === "string" ? params.protocolVersion : mcpProtocolVersion
        const protocolVersion = mcpProtocolVersions.includes(requested) ? requested : mcpProtocolVersion
        return {protocolVersion, capabilities: {tools: {listChanged: false}}, serverInfo: {name: "saidatela", version: "1"}, instructions}
    }
    if (method === "ping") {
        return {}
    }
    if (method === "tools/list") {
        return {tools}
    }
    if (method === "resources/list") {
        return {resources: []}
    }
    if (method === "prompts/list") {
        return {prompts: []}
    }
    if (method === "tools/call") {
        return callNamedTool(params, tools, callTool)
    }
    throw new McpRpcError(-32601, `Method not found: ${method}`)
}

// Execute one tool and wrap the text the assistant should show.
async function callNamedTool(params: unknown, tools: McpToolDefinition[], callTool: McpCall): Promise<unknown> {
    const name = params && typeof params === "object" && "name" in params && typeof params.name === "string" ? params.name : ""
    const args = params && typeof params === "object" && "arguments" in params && params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? (params.arguments as Record<string, unknown>) : {}
    if (!name || !tools.some((tool) => tool.name === name)) {
        throw new McpRpcError(-32602, `Unknown tool: ${name || "(missing)"}`)
    }
    try {
        const text = await callTool(name, args)
        return {content: [{type: "text", text}], isError: false}
    } catch (error: unknown) {
        if (error instanceof McpToolError) {
            return {content: [{type: "text", text: error.message}], isError: true}
        }
        throw error
    }
}
