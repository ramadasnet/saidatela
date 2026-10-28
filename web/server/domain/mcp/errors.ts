// Errors the MCP tools return to the assistant as a failed tool result.

export class McpToolError extends Error {
    constructor(message: string) {
        super(message)
        this.name = "McpToolError"
    }
}

// JSON-RPC failure (unknown method, invalid params) rather than a tool result.
export class McpRpcError extends Error {
    code: number

    constructor(code: number, message: string) {
        super(message)
        this.name = "McpRpcError"
        this.code = code
    }
}

// Turn a domain-layer HTTP error with a client (4xx) status into a tool error the assistant can
// read back to the parent, such as a plan limit or a not-found reason. Anything else stays an
// unexpected error so internals never leak into the tool result.
export function asMcpToolError(error: unknown): McpToolError | null {
    if (error instanceof McpToolError) {
        return error
    }
    if (
        error &&
        typeof error === "object" &&
        "statusCode" in error &&
        typeof error.statusCode === "number" &&
        error.statusCode >= 400 &&
        error.statusCode < 500 &&
        "statusMessage" in error &&
        typeof error.statusMessage === "string" &&
        error.statusMessage
    ) {
        return new McpToolError(error.statusMessage)
    }
    return null
}
