// OAuth 2.1 authorization server for MCP clients (MCP authorization spec 2025-11-25): dynamic
// client registration (RFC 7591), Client ID Metadata Documents, PKCE authorization codes with a
// browser consent page, and rotating refresh tokens. Protocol error bodies stay English, like the
// MCP tool text; only the consent page errors are localized.
import {createHash} from "node:crypto"
import {lookup} from "node:dns/promises"
import {request as httpsRequest} from "node:https"
import type {Doc} from "~~/shared/types/domain"
import type {FamilyDocument, OAuthClientDocument, UserDocument} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {
    approveOAuthAuthorization,
    consumeOAuthAuthorizationCode,
    deleteMcpConnectionByTokenHash,
    deleteMcpConnectionsForFamily,
    deleteOAuthAuthorization,
    getFamily,
    getMcpConnectionByRefreshHash,
    getOAuthClient,
    getPendingOAuthAuthorization,
    getUser,
    insertMcpConnection,
    insertOAuthAuthorization,
    insertOAuthClient,
    rotateMcpConnection,
    upsertOAuthClient
} from "../../data/records"
import {generateOpaqueToken, hashSecret, hashesMatch} from "../../utils/codes"
import logger from "../../utils/logger"
import {consumeRateLimit} from "../../utils/rate-limit"
import {getSettings, isBillingConfigured} from "../../utils/settings"
import {localizedError, tr} from "../../utils/i18n"
import {planLimits} from "../family/entitlement"

// An OAuth protocol failure carrying the HTTP status and the RFC 6749 error code.
export class OAuthError extends Error {
    constructor(
        public status: number,
        public oauthError: string,
        description: string
    ) {
        super(description)
        this.name = "OAuthError"
    }
}

// The protected resource this authorization server issues tokens for.
export function mcpResource(): string {
    return `${getSettings().app.url}/api/mcp`
}

// The issuer identifier: the application origin.
export function issuer(): string {
    return getSettings().app.url
}

// RFC 7636 section 4.1: 43 to 128 unreserved characters.
const pkceVerifierPattern = /^[A-Za-z0-9\-._~]{43,128}$/
const authMethods = new Set(["none", "client_secret_post", "client_secret_basic"])
const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"])
// Custom URI schemes that must never be a redirect target. Everything else non-http(s) is allowed
// so native apps can use their own scheme (cursor://, vscode://, ...).
const forbiddenSchemes = new Set(["javascript:", "data:", "file:", "vbscript:", "about:", "blob:", "ftp:", "ws:", "wss:"])

// Whether a redirect URI is acceptable for a client registration: absolute, fragment-free, https,
// http only to loopback hosts, or a custom app scheme that is not on the forbidden list.
export function validRedirectUri(raw: unknown): raw is string {
    if (typeof raw !== "string" || raw.includes("#")) {
        return false
    }
    let url: URL
    try {
        url = new URL(raw)
    } catch {
        return false
    }
    if (url.protocol === "https:") {
        return true
    }
    if (url.protocol === "http:") {
        return loopbackHosts.has(url.hostname.toLowerCase())
    }
    return !forbiddenSchemes.has(url.protocol)
}

// Whether a client_id can be a Client ID Metadata Document URL: https, a non-root path, no
// fragment, no userinfo and the default port.
export function validClientMetadataUrl(raw: unknown): raw is string {
    if (typeof raw !== "string") {
        return false
    }
    let url: URL
    try {
        url = new URL(raw)
    } catch {
        return false
    }
    return url.protocol === "https:" && url.pathname !== "/" && !url.hash && !url.username && !url.password && (!url.port || url.port === "443")
}

// Parse a dotted IPv4 address into octets, or null.
function ipv4Octets(ip: string): number[] | null {
    const parts = ip.split(".")
    if (parts.length !== 4) {
        return null
    }
    const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN))
    return octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255) ? octets : null
}

// Parse an IPv6 address into its eight 16-bit groups; an embedded IPv4 tail counts as two groups.
function ipv6Groups(ip: string): number[] | null {
    let address = ip.trim().toLowerCase().split("%", 1)[0]!
    if (address.includes(".")) {
        const index = address.lastIndexOf(":")
        if (index < 0) {
            return null
        }
        const v4 = ipv4Octets(address.slice(index + 1))
        if (!v4) {
            return null
        }
        address = `${address.slice(0, index + 1)}${((v4[0]! << 8) | v4[1]!).toString(16)}:${((v4[2]! << 8) | v4[3]!).toString(16)}`
    }
    const halves = address.split("::")
    if (halves.length > 2) {
        return null
    }
    const left = (halves[0] ?? "").split(":").filter((part) => part !== "")
    const right = halves.length === 2 ? (halves[1] ?? "").split(":").filter((part) => part !== "") : []
    if ((halves.length === 1 && left.length !== 8) || left.length + right.length > 7) {
        return null
    }
    const parts = [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right]
    const groups = parts.map((part) => (part.length <= 4 ? Number.parseInt(part, 16) : Number.NaN))
    return groups.every((group) => Number.isInteger(group) && group >= 0 && group <= 0xffff) ? groups : null
}

// Whether a resolved address must not be fetched for a Client ID Metadata Document: loopback,
// private, link-local, CGNAT, ULA, multicast, unspecified, or an IPv4-mapped form of those.
// Unparseable addresses are refused too.
export function isPrivateNetworkAddress(ip: string): boolean {
    const v4 = ipv4Octets(ip)
    if (v4) {
        const [a, b] = v4
        return a === 0 || a === 10 || a === 127 || (a === 100 && b! >= 64 && b! <= 127) || (a === 169 && b === 254) || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168) || a! >= 224
    }
    const groups = ipv6Groups(ip)
    if (!groups) {
        return true
    }
    const head = groups[0]!
    const last = groups[7]!
    if (groups.every((group) => group === 0)) {
        // "::" unspecified.
        return true
    }
    if (last === 1 && groups.slice(0, 7).every((group) => group === 0)) {
        // "::1" loopback.
        return true
    }
    if (groups.slice(0, 5).every((group) => group === 0) && (groups[5] === 0xffff || groups[5] === 0)) {
        // IPv4-mapped "::ffff:a.b.c.d" (and the deprecated "::a.b.c.d"): apply the IPv4 rules.
        const hi = groups[6]!
        return isPrivateNetworkAddress(`${hi >> 8}.${hi & 255}.${last >> 8}.${last & 255}`)
    }
    return (head & 0xffc0) === 0xfe80 || (head & 0xfe00) === 0xfc00 || (head & 0xff00) === 0xff00
}

const metadataMaxBytes = 64 * 1024

// GET an https URL connecting only to the already validated addresses, so a DNS answer that changes
// after the check cannot redirect the request; TLS still verifies the original hostname. Redirects
// are not followed. `body` is null for a non-2xx status or a body larger than the cap.
function fetchPinned(url: URL, addresses: {address: string; family: number}[]): Promise<{body: string | null}> {
    return new Promise((resolve, reject) => {
        const req = httpsRequest(
            url,
            {
                method: "GET",
                headers: {Accept: "application/json"},
                timeout: 5000,
                lookup: (_hostname, options, callback) => {
                    if (options.all) {
                        callback(null, addresses)
                    } else {
                        callback(null, addresses[0]!.address, addresses[0]!.family)
                    }
                }
            },
            (res) => {
                if (!res.statusCode || res.statusCode < 200 || res.statusCode > 299) {
                    resolve({body: null})
                    req.destroy()
                    return
                }
                const chunks: Buffer[] = []
                let size = 0
                res.on("data", (chunk: Buffer) => {
                    size += chunk.length
                    if (size > metadataMaxBytes) {
                        resolve({body: null})
                        req.destroy()
                        return
                    }
                    chunks.push(chunk)
                })
                res.on("end", () => resolve({body: Buffer.concat(chunks).toString("utf8")}))
                res.on("error", reject)
            }
        )
        req.on("timeout", () => req.destroy(new Error("Request timed out")))
        req.on("error", reject)
        req.end()
    })
}

// Fetch and validate a Client ID Metadata Document, refreshing the cached client row.
// The host is resolved first and every address must be public; the request is then pinned to the
// validated addresses so a DNS-rebinding answer cannot reach a private host. Returns null when the
// document cannot be used.
export async function fetchClientMetadata(clientId: string): Promise<Doc<OAuthClientDocument> | null> {
    const url = new URL(clientId)
    let addresses
    try {
        addresses = await lookup(url.hostname, {all: true})
    } catch (error) {
        logger.warn("OAuth.clientMetadata", clientId, "DNS lookup failed", error)
        return null
    }
    if (!addresses.length || addresses.some((entry) => isPrivateNetworkAddress(entry.address))) {
        logger.warn("OAuth.clientMetadata", clientId, "Refused a non-public metadata host")
        return null
    }
    let text: string | null
    try {
        text = (await fetchPinned(url, addresses)).body
    } catch (error) {
        logger.warn("OAuth.clientMetadata", clientId, "Fetch failed", error)
        return null
    }
    let metadata: Record<string, unknown> = {}
    try {
        const parsed: unknown = text ? JSON.parse(text) : null
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            metadata = parsed as Record<string, unknown>
        }
    } catch {
        metadata = {}
    }
    const redirectUris = Array.isArray(metadata.redirect_uris) ? metadata.redirect_uris : []
    if (metadata.client_id !== clientId || typeof metadata.client_name !== "string" || !metadata.client_name.trim() || !redirectUris.length || !redirectUris.every(validRedirectUri)) {
        logger.warn("OAuth.clientMetadata", clientId, "Invalid client metadata document")
        return null
    }
    const authMethod = metadata.token_endpoint_auth_method
    if (authMethod !== undefined && authMethod !== "none") {
        // CIMD clients are always public clients; a secret-bearing method is refused.
        logger.warn("OAuth.clientMetadata", clientId, `Unsupported token_endpoint_auth_method ${String(authMethod)}`)
        return null
    }
    const now = new Date()
    const client: Doc<OAuthClientDocument> = {
        _id: clientId,
        kind: "cimd",
        clientName: metadata.client_name.trim().slice(0, 100),
        redirectUris: redirectUris as string[],
        tokenEndpointAuthMethod: "none",
        createdAt: now,
        metadataExpiresAt: new Date(now.getTime() + getSettings().auth.mcp.clientMetadataHours * 60 * 60 * 1000)
    }
    if (typeof metadata.client_uri === "string") {
        client.clientUri = metadata.client_uri
    }
    await upsertOAuthClient(client)
    logger.info("OAuth.clientMetadata", clientId, "Metadata cached")
    return client
}

// Resolve a client_id to its registration: a DCR row, or a CIMD URL whose document is cached for
// `clientMetadataHours` and fetched (rate limited per caller IP) when missing or stale.
async function resolveClient(clientId: string, ip?: string): Promise<Doc<OAuthClientDocument> | null> {
    if (validClientMetadataUrl(clientId)) {
        const now = new Date()
        const cached = await getOAuthClient(clientId)
        if (cached?.kind === "cimd" && (!cached.metadataExpiresAt || cached.metadataExpiresAt > now)) {
            return cached
        }
        const settings = getSettings()
        if (settings.rateLimit.enabled && !consumeRateLimit(settings.rateLimit.oauthClient, [`oauthClient:ip:${ip || "unknown"}`]).allowed) {
            logger.warn("OAuth.clientMetadata", clientId, "Metadata fetch rate limited")
            return null
        }
        return fetchClientMetadata(clientId)
    }
    const client = await getOAuthClient(clientId)
    return client?.kind === "dcr" ? client : null
}

// Host name shown to the parent for a client: the metadata document host for CIMD, otherwise the
// host of the first registered redirect URI.
export function oauthClientHost(clientId: string, redirectUris: string[]): string {
    try {
        return new URL(clientId).host
    } catch {
        // Not a URL: a dynamically registered client.
    }
    for (const uri of redirectUris) {
        try {
            return new URL(uri).host || uri
        } catch {
            // Try the next registered URI.
        }
    }
    return clientId
}

// Host (or scheme + host for custom schemes) shown for a redirect target.
function displayHost(uri: string): string {
    try {
        const url = new URL(uri)
        return url.protocol === "http:" || url.protocol === "https:" ? url.host : `${url.protocol}//${url.host}`
    } catch {
        return uri
    }
}

// Whether the redirect returns to an app on the parent's own device: loopback or a custom scheme.
function isLocalRedirect(uri: string): boolean {
    try {
        const url = new URL(uri)
        if (url.protocol === "http:") {
            return loopbackHosts.has(url.hostname.toLowerCase())
        }
        return url.protocol !== "https:"
    } catch {
        return false
    }
}

// Add parameters to a redirect URI, preserving query parameters it already carries.
function appendQuery(uri: string, params: Record<string, string | undefined>): string {
    const entries = Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== undefined)
    try {
        const url = new URL(uri)
        for (const [key, value] of entries) {
            url.searchParams.set(key, value)
        }
        return url.toString()
    } catch {
        const separator = uri.includes("?") ? "&" : "?"
        return `${uri}${separator}${new URLSearchParams(entries).toString()}`
    }
}

// Whether a requested redirect URI matches a registered one. Loopback http URIs may use any port
// (RFC 8252); everything else requires an exact string match.
function redirectUriMatches(registered: string[], requested: string): boolean {
    if (registered.includes(requested)) {
        return true
    }
    let target: URL
    try {
        target = new URL(requested)
    } catch {
        return false
    }
    if (target.protocol !== "http:" || !loopbackHosts.has(target.hostname.toLowerCase())) {
        return false
    }
    return registered.some((uri) => {
        try {
            const candidate = new URL(uri)
            return candidate.protocol === "http:" && candidate.hostname.toLowerCase() === target.hostname.toLowerCase() && candidate.pathname === target.pathname && candidate.search === target.search
        } catch {
            return false
        }
    })
}

// A resource indicator normalized for comparison: scheme and host case and a trailing slash ignored.
function normalizeResource(value: string): string {
    try {
        const url = new URL(value)
        const path = url.pathname.replace(/\/+$/, "")
        return `${url.protocol}//${url.host}${path}${url.search}${url.hash}`
    } catch {
        return value
    }
}

// Register a client dynamically (RFC 7591) and return the registration response.
export async function registerClient(body: unknown): Promise<Record<string, unknown>> {
    const metadata = body && typeof body === "object" ? (body as Record<string, unknown>) : {}
    const redirectUris = Array.isArray(metadata.redirect_uris) ? metadata.redirect_uris : null
    if (!redirectUris?.length || !redirectUris.every(validRedirectUri)) {
        throw new OAuthError(400, "invalid_redirect_uri", "redirect_uris must be a non-empty array of allowed absolute URIs")
    }
    const invalid = (description: string) => new OAuthError(400, "invalid_client_metadata", description)
    if (metadata.grant_types !== undefined && (!Array.isArray(metadata.grant_types) || !metadata.grant_types.every((grant) => grant === "authorization_code" || grant === "refresh_token"))) {
        throw invalid("grant_types must be a subset of authorization_code and refresh_token")
    }
    if (metadata.response_types !== undefined && (!Array.isArray(metadata.response_types) || !metadata.response_types.every((response) => response === "code"))) {
        throw invalid("response_types must be a subset of code")
    }
    const authMethod = metadata.token_endpoint_auth_method
    if (authMethod !== undefined && (typeof authMethod !== "string" || !authMethods.has(authMethod))) {
        throw invalid("token_endpoint_auth_method must be one of none, client_secret_post, client_secret_basic")
    }
    const clientName = (typeof metadata.client_name === "string" && metadata.client_name.trim() ? metadata.client_name.trim() : "MCP client").slice(0, 100)
    const clientUri = metadata.client_uri === undefined ? undefined : typeof metadata.client_uri === "string" && metadata.client_uri.startsWith("https://") ? metadata.client_uri : undefined
    if (metadata.client_uri !== undefined && !clientUri) {
        throw invalid("client_uri must be an https URI")
    }
    const now = new Date()
    const client: Doc<OAuthClientDocument> = {
        _id: generateOpaqueToken(),
        kind: "dcr",
        clientName,
        redirectUris: redirectUris as string[],
        tokenEndpointAuthMethod: (authMethod as OAuthClientDocument["tokenEndpointAuthMethod"] | undefined) ?? "none",
        createdAt: now
    }
    const response: Record<string, unknown> = {}
    if (clientUri) {
        client.clientUri = clientUri
        response.client_uri = clientUri
    }
    if (client.tokenEndpointAuthMethod !== "none") {
        const secret = generateOpaqueToken()
        client.clientSecretHash = hashSecret(secret)
        response.client_secret = secret
        response.client_secret_expires_at = 0
    }
    await insertOAuthClient(client)
    logger.info("OAuth.register", `Client ${client._id}`, client.clientName)
    return {
        client_id: client._id,
        client_id_issued_at: Math.floor(now.getTime() / 1000),
        ...response,
        client_name: client.clientName,
        redirect_uris: client.redirectUris,
        token_endpoint_auth_method: client.tokenEndpointAuthMethod,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"]
    }
}

export interface AuthorizationParams {
    response_type?: unknown
    client_id?: unknown
    redirect_uri?: unknown
    code_challenge?: unknown
    code_challenge_method?: unknown
    state?: unknown
    scope?: unknown
    resource?: unknown
}

export type AuthorizationStart = {kind: "consent"; requestToken: string} | {kind: "redirect"; url: string} | {kind: "error"; message: string}

// Start an authorization request. Unknown clients and redirect URI mismatches never reach the
// client (an error page is shown instead); parameter errors go back to the registered redirect
// URI as OAuth error parameters; a valid request lands on the consent page.
export async function startAuthorization(params: AuthorizationParams, ip?: string): Promise<AuthorizationStart> {
    const clientId = typeof params.client_id === "string" ? params.client_id : ""
    if (!clientId) {
        return {kind: "error", message: tr("server.errors.oauthUnknownClient")}
    }
    const client = await resolveClient(clientId, ip)
    if (!client) {
        return {kind: "error", message: tr("server.errors.oauthUnknownClient")}
    }
    const requested = typeof params.redirect_uri === "string" ? params.redirect_uri : undefined
    let redirectUri: string
    if (!requested) {
        if (client.redirectUris.length !== 1) {
            return {kind: "error", message: tr("server.errors.oauthRedirectMismatch")}
        }
        redirectUri = client.redirectUris[0]!
    } else {
        if (!redirectUriMatches(client.redirectUris, requested)) {
            return {kind: "error", message: tr("server.errors.oauthRedirectMismatch")}
        }
        redirectUri = requested
    }
    const state = typeof params.state === "string" && params.state ? params.state : undefined
    const fail = (error: string, description: string): AuthorizationStart => ({
        kind: "redirect",
        url: appendQuery(redirectUri, {error, error_description: description, ...(state ? {state} : {}), iss: issuer()})
    })
    if (params.response_type !== "code") {
        return fail("unsupported_response_type", "response_type must be code")
    }
    const codeChallenge = typeof params.code_challenge === "string" ? params.code_challenge : ""
    if (!codeChallenge) {
        return fail("invalid_request", "code_challenge is required")
    }
    if (params.code_challenge_method !== "S256") {
        return fail("invalid_request", "code_challenge_method must be S256")
    }
    if (typeof params.resource === "string" && params.resource && normalizeResource(params.resource) !== mcpResource()) {
        return fail("invalid_target", "resource must be the MCP resource")
    }
    const now = new Date()
    const requestToken = generateOpaqueToken()
    await insertOAuthAuthorization({
        _id: createId(),
        requestHash: hashSecret(requestToken),
        clientId: client._id,
        redirectUri,
        state,
        codeChallenge,
        scope: "mcp",
        resource: mcpResource(),
        createdAt: now,
        expiresAt: new Date(now.getTime() + getSettings().auth.mcp.authorizationMinutes * 60 * 1000)
    })
    return {kind: "consent", requestToken}
}

export interface AuthorizationDescription {
    clientName: string
    clientHost: string
    clientKind: "dcr" | "cimd"
    redirectHost: string
    localRedirect: boolean
    mcpAvailable: boolean
    billingConfigured: boolean
    email: string
}

// Describe a pending consent request for the consent page. Expired or already decided requests are gone.
export async function describeAuthorization(token: string, user: Doc<UserDocument>, family: Doc<FamilyDocument>): Promise<AuthorizationDescription> {
    const authorization = await getPendingOAuthAuthorization(hashSecret(token), new Date())
    const client = authorization ? await getOAuthClient(authorization.clientId) : null
    if (!authorization || !client) {
        throw localizedError(404, "server.errors.oauthRequestInvalid")
    }
    return {
        clientName: client.clientName,
        clientHost: oauthClientHost(client._id, client.redirectUris),
        clientKind: client.kind,
        redirectHost: displayHost(authorization.redirectUri),
        localRedirect: isLocalRedirect(authorization.redirectUri),
        mcpAvailable: planLimits(family).mcp,
        billingConfigured: isBillingConfigured(),
        email: user.email
    }
}

// Decide a pending consent request: approve mints a single-use authorization code, deny reports
// access_denied. Both end on the client redirect URI with state and iss echoed back.
export async function decideAuthorization(token: string, user: Doc<UserDocument>, family: Doc<FamilyDocument>, approve: boolean): Promise<{redirectUrl: string}> {
    const now = new Date()
    const authorization = await getPendingOAuthAuthorization(hashSecret(token), now)
    if (!authorization) {
        throw localizedError(404, "server.errors.oauthRequestInvalid")
    }
    const params = authorization.state ? {state: authorization.state} : {}
    if (!approve) {
        await deleteOAuthAuthorization(authorization._id)
        logger.info("OAuth.decide", `Client ${authorization.clientId}`, `User ${user._id}`, "Denied")
        return {redirectUrl: appendQuery(authorization.redirectUri, {error: "access_denied", ...params, iss: issuer()})}
    }
    if (!planLimits(family).mcp) {
        throw localizedError(403, "server.errors.mcpPlan")
    }
    const code = generateOpaqueToken()
    const approved = await approveOAuthAuthorization(authorization.requestHash!, user._id, hashSecret(code), new Date(now.getTime() + getSettings().auth.mcp.codeSeconds * 1000), now)
    if (!approved) {
        throw localizedError(404, "server.errors.oauthRequestInvalid")
    }
    logger.info("OAuth.decide", `Client ${authorization.clientId}`, `User ${user._id}`, "Approved")
    return {redirectUrl: appendQuery(authorization.redirectUri, {code, ...params, iss: issuer()})}
}

export interface TokenParams {
    grant_type?: unknown
    code?: unknown
    redirect_uri?: unknown
    code_verifier?: unknown
    client_id?: unknown
    client_secret?: unknown
    refresh_token?: unknown
    resource?: unknown
    token?: unknown
}

// Parse a form-encoded token or revocation body, refusing repeated parameters (RFC 6749 section 3.2).
export function parseTokenParams(body: string | undefined): TokenParams {
    const params: Record<string, string> = {}
    for (const [key, value] of new URLSearchParams(body ?? "")) {
        if (Object.hasOwn(params, key)) {
            throw new OAuthError(400, "invalid_request", `The ${key} parameter must not be repeated`)
        }
        params[key] = value
    }
    return params as TokenParams
}

export interface TokenResponse {
    access_token: string
    token_type: "Bearer"
    expires_in: number
    refresh_token: string
    scope: string
}

// Decode an HTTP Basic client credential (RFC 6749: client_id and secret are form-encoded).
function basicCredentials(header: string | undefined): {id: string; secret: string} | null {
    const match = /^Basic\s+(\S+)$/i.exec(header?.trim() ?? "")
    if (!match) {
        return null
    }
    const decoded = Buffer.from(match[1]!, "base64").toString("utf8")
    const separator = decoded.indexOf(":")
    if (separator < 0) {
        return null
    }
    const safe = (value: string) => {
        try {
            return decodeURIComponent(value)
        } catch {
            return value
        }
    }
    return {id: safe(decoded.slice(0, separator)), secret: safe(decoded.slice(separator + 1))}
}

const invalidClient = () => new OAuthError(401, "invalid_client", "Client authentication failed")

// Authenticate the calling client for the token and revocation endpoints. Public clients need no
// secret; confidential clients must use the authentication method they registered with.
async function authenticateClient(params: TokenParams, authorizationHeader?: string): Promise<Doc<OAuthClientDocument>> {
    const basic = basicCredentials(authorizationHeader)
    const bodyId = typeof params.client_id === "string" ? params.client_id : undefined
    const bodySecret = typeof params.client_secret === "string" ? params.client_secret : undefined
    if (basic && bodySecret) {
        // Only one client authentication method may be used per request.
        throw invalidClient()
    }
    const clientId = basic?.id ?? bodyId
    if (!clientId || (basic && bodyId && basic.id !== bodyId)) {
        throw invalidClient()
    }
    const client = await getOAuthClient(clientId)
    if (!client) {
        throw invalidClient()
    }
    if (client.tokenEndpointAuthMethod === "none") {
        // Public clients carry no secret; a stray one is ignored.
        return client
    }
    const presented = client.tokenEndpointAuthMethod === "client_secret_basic" ? basic?.secret : basic ? undefined : bodySecret
    if (!presented || !client.clientSecretHash || !hashesMatch(hashSecret(presented), client.clientSecretHash)) {
        throw invalidClient()
    }
    return client
}

// Issue a token response with a fresh access and refresh token.
function tokenResponse(accessToken: string, refreshToken: string): TokenResponse {
    return {access_token: accessToken, token_type: "Bearer", expires_in: getSettings().auth.mcp.accessTokenMinutes * 60, refresh_token: refreshToken, scope: "mcp"}
}

// Load the approving user and family and confirm the plan still includes MCP; losing the plan
// revokes every connection of the family.
async function authorizedContext(userId: string): Promise<{user: Doc<UserDocument>; family: Doc<FamilyDocument>}> {
    const user = await getUser(userId)
    if (!user) {
        throw new OAuthError(400, "invalid_grant", "The account no longer exists")
    }
    const family = await getFamily(user.familyId)
    if (!family || !planLimits(family).mcp) {
        if (family) {
            await deleteMcpConnectionsForFamily(family._id)
        }
        throw new OAuthError(400, "invalid_grant", "MCP is not available on the family plan")
    }
    return {user, family}
}

// Store a new approved connection and return its token response. A client keeps one connection per
// user: a new approval replaces the previous one and invalidates its tokens.
async function issueConnection(client: Doc<OAuthClientDocument>, userId: string): Promise<TokenResponse> {
    const settings = getSettings().auth.mcp
    const now = new Date()
    const accessToken = generateOpaqueToken()
    const refreshToken = generateOpaqueToken()
    await insertMcpConnection({
        _id: createId(),
        userId,
        clientId: client._id,
        clientName: client.clientName,
        scope: "mcp",
        resource: mcpResource(),
        accessTokenHash: hashSecret(accessToken),
        accessExpiresAt: new Date(now.getTime() + settings.accessTokenMinutes * 60 * 1000),
        refreshTokenHash: hashSecret(refreshToken),
        refreshExpiresAt: new Date(now.getTime() + settings.refreshTokenDays * 24 * 60 * 60 * 1000),
        createdAt: now
    })
    logger.info("OAuth.token", `Client ${client._id}`, `User ${userId}`, "Issued")
    return tokenResponse(accessToken, refreshToken)
}

// Exchange an authorization code: the code is consumed atomically, then client, redirect URI and
// PKCE verifier must match the authorization that produced it.
async function grantAuthorizationCode(client: Doc<OAuthClientDocument>, params: TokenParams): Promise<TokenResponse> {
    const code = typeof params.code === "string" ? params.code : ""
    if (!code) {
        throw new OAuthError(400, "invalid_request", "code is required")
    }
    const authorization = await consumeOAuthAuthorizationCode(hashSecret(code), new Date())
    if (!authorization || !authorization.userId) {
        throw new OAuthError(400, "invalid_grant", "The authorization code is invalid or expired")
    }
    // redirect_uri is required here only when it was part of the authorization request (RFC 6749 4.1.3).
    if (authorization.clientId !== client._id || (params.redirect_uri !== undefined && params.redirect_uri !== authorization.redirectUri)) {
        throw new OAuthError(400, "invalid_grant", "The authorization code does not match this client")
    }
    const verifier = typeof params.code_verifier === "string" ? params.code_verifier : ""
    if (!pkceVerifierPattern.test(verifier)) {
        throw new OAuthError(400, "invalid_grant", "code_verifier is not a valid PKCE verifier")
    }
    if (createHash("sha256").update(verifier).digest("base64url") !== authorization.codeChallenge) {
        throw new OAuthError(400, "invalid_grant", "code_verifier does not match")
    }
    if (typeof params.resource === "string" && params.resource && normalizeResource(params.resource) !== authorization.resource) {
        throw new OAuthError(400, "invalid_target", "resource must be the MCP resource")
    }
    const {user} = await authorizedContext(authorization.userId)
    return issueConnection(client, user._id)
}

// Exchange a refresh token: rotation issues new tokens, moves the presented current token to the
// previous slot (one retry of a lost response stays valid) and slides the refresh expiry forward.
async function grantRefreshToken(client: Doc<OAuthClientDocument>, params: TokenParams): Promise<TokenResponse> {
    const token = typeof params.refresh_token === "string" ? params.refresh_token : ""
    if (!token) {
        throw new OAuthError(400, "invalid_request", "refresh_token is required")
    }
    const hash = hashSecret(token)
    const connection = await getMcpConnectionByRefreshHash(hash, new Date())
    if (!connection || connection.clientId !== client._id) {
        throw new OAuthError(400, "invalid_grant", "The refresh token is invalid or expired")
    }
    await authorizedContext(connection.userId)
    const settings = getSettings().auth.mcp
    const now = new Date()
    const accessToken = generateOpaqueToken()
    const refreshToken = generateOpaqueToken()
    const presented = connection.refreshTokenHash === hash ? "current" : "previous"
    const rotated = await rotateMcpConnection(
        connection._id,
        presented,
        hash,
        hashSecret(accessToken),
        new Date(now.getTime() + settings.accessTokenMinutes * 60 * 1000),
        hashSecret(refreshToken),
        new Date(now.getTime() + settings.refreshTokenDays * 24 * 60 * 60 * 1000)
    )
    if (!rotated) {
        // A concurrent rotation already consumed this token.
        throw new OAuthError(400, "invalid_grant", "The refresh token is invalid or expired")
    }
    logger.info("OAuth.token", `Client ${client._id}`, `User ${connection.userId}`, "Refreshed")
    return tokenResponse(accessToken, refreshToken)
}

// Handle POST /api/oauth/token (form encoded) for the authorization_code and refresh_token grants.
export async function exchangeToken(params: TokenParams, authorizationHeader?: string): Promise<TokenResponse> {
    const client = await authenticateClient(params, authorizationHeader)
    if (params.grant_type === "authorization_code") {
        return grantAuthorizationCode(client, params)
    }
    if (params.grant_type === "refresh_token") {
        return grantRefreshToken(client, params)
    }
    if (params.grant_type === undefined) {
        throw new OAuthError(400, "invalid_request", "grant_type is required")
    }
    throw new OAuthError(400, "unsupported_grant_type", "grant_type must be authorization_code or refresh_token")
}

// Handle POST /api/oauth/revoke (RFC 7009): delete the connection whose access or refresh token
// was presented by its owning client. Unknown tokens are a no-op.
export async function revokeToken(params: TokenParams, authorizationHeader?: string): Promise<void> {
    const client = await authenticateClient(params, authorizationHeader)
    const token = typeof params.token === "string" ? params.token : ""
    if (!token) {
        return
    }
    const removed = await deleteMcpConnectionByTokenHash(client._id, hashSecret(token))
    logger.info("OAuth.revoke", `Client ${client._id}`, removed ? "Connection revoked" : "Unknown token")
}
