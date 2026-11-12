// RFC 9728 protected resource metadata for the MCP endpoint.
import {issuer, mcpResource} from "../../../domain/mcp/oauth"
import {getSettings} from "../../../utils/settings"

export default defineEventHandler(() => ({
    resource: mcpResource(),
    authorization_servers: [issuer()],
    scopes_supported: ["mcp"],
    bearer_methods_supported: ["header"],
    resource_name: getSettings().app.name
}))
