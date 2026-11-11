// RFC 8414 authorization server metadata for the MCP OAuth endpoints.
import {issuer} from "../../domain/mcp/oauth"

export default defineEventHandler(() => {
    const base = issuer()
    return {
        issuer: base,
        authorization_endpoint: `${base}/api/oauth/authorize`,
        token_endpoint: `${base}/api/oauth/token`,
        registration_endpoint: `${base}/api/oauth/register`,
        revocation_endpoint: `${base}/api/oauth/revoke`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
        revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
        scopes_supported: ["mcp"],
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true
    }
})
