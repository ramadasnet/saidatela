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
