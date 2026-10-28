// Describe the social login providers (Google, Microsoft, Apple) and how to read a profile from them.
import {sign} from "node:crypto"
import {readFileSync} from "node:fs"
import type {AuthProvider} from "~~/shared/types/domain"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"

export interface OAuthProfile {
    id: string
    email?: string
    emailVerified: boolean
    displayName?: string
    avatarUrl?: string
}

// Token endpoint response (only the fields the providers use).
export interface OAuthTokens {
    access_token: string
    id_token?: string
}

export interface OAuthProviderDefinition {
    provider: AuthProvider
    label: string
    clientId: string
    clientSecret: string
    authorizeUrl: string
    tokenUrl: string
    scopes: string[]
    // Providers without PKCE support bind the login to the ID token with a nonce instead.
    pkce: boolean
    extraAuthorizeParams?: Record<string, string>
    fetchProfile(tokens: OAuthTokens, nonce?: string): Promise<OAuthProfile>
}

// Call a provider profile endpoint and fail loudly on non-2xx responses.
async function fetchJson<T>(url: string, accessToken: string, provider: AuthProvider): Promise<T> {
    const response = await fetch(url, {headers: {Authorization: `Bearer ${accessToken}`}})
    if (!response.ok) {
        logger.error("OAuth.fetchProfile", provider, `Profile endpoint returned ${response.status}`)
        throw createError({statusCode: 502, statusMessage: `Could not read the ${provider} profile`})
    }
    return (await response.json()) as T
}

// Google OpenID Connect profile.
function googleDefinition(): OAuthProviderDefinition {
    const settings = getSettings().auth.google
    return {
        provider: "google",
        label: "Google",
        clientId: settings.clientId,
        clientSecret: settings.clientSecret,
        authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
        tokenUrl: "https://oauth2.googleapis.com/token",
        scopes: ["openid", "email", "profile"],
        pkce: true,
        extraAuthorizeParams: {prompt: "select_account"},
        async fetchProfile(tokens) {
            const info = await fetchJson<{sub: string; email?: string; email_verified?: boolean; name?: string; picture?: string}>("https://openidconnect.googleapis.com/v1/userinfo", tokens.access_token, "google")
            return {id: info.sub, email: info.email, emailVerified: Boolean(info.email_verified), displayName: info.name, avatarUrl: info.picture}
        }
    }
}

// Decode the claims of an ID token received directly from a provider's token endpoint.
// The token comes straight from the provider over TLS, so the signature check is optional (OpenID Connect Core 3.1.3.7).
function idTokenClaims<T>(idToken: string | undefined): Partial<T> {
    try {
        return JSON.parse(Buffer.from(idToken?.split(".")[1] ?? "", "base64url").toString("utf8")) ?? {}
    } catch {
        return {}
    }
}

// Tenant id of personal Microsoft accounts (Outlook, Hotmail, Live).
const microsoftConsumerTenant = "9188040d-6c67-4c5b-b112-36a304b66dad"

// Accept only personal Microsoft accounts. Work and school accounts are rejected: their email is set by the
// organization's admin and is not proof of ownership, so it must not be used to link accounts by email.
export function assertMicrosoftConsumer(idToken: string | undefined, clientId: string): void {
    const claims = idTokenClaims<{aud: string; tid: string}>(idToken)
    if (claims.aud !== clientId || claims.tid !== microsoftConsumerTenant) {
        logger.warn("OAuth.fetchProfile", "microsoft", `Rejected tenant ${claims.tid ?? "unknown"}`)
        throw createError({statusCode: 403, statusMessage: "Only personal Microsoft accounts are supported. Use another sign in option for work or school accounts."})
    }
}

// Microsoft identity platform restricted to personal accounts, using Microsoft Graph for the profile.
function microsoftDefinition(): OAuthProviderDefinition {
    const settings = getSettings().auth.microsoft
    return {
        provider: "microsoft",
        label: "Microsoft",
        clientId: settings.clientId,
        clientSecret: settings.clientSecret,
        authorizeUrl: "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize",
        tokenUrl: "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
        scopes: ["openid", "email", "profile", "User.Read"],
        pkce: true,
        extraAuthorizeParams: {prompt: "select_account", response_mode: "query"},
        async fetchProfile(tokens) {
            assertMicrosoftConsumer(tokens.id_token, settings.clientId)
            const me = await fetchJson<{id: string; mail?: string | null; userPrincipalName?: string; displayName?: string}>("https://graph.microsoft.com/v1.0/me", tokens.access_token, "microsoft")
            const email = me.mail || (me.userPrincipalName?.includes("@") ? me.userPrincipalName : undefined)
            // Personal accounts sign in with an address Microsoft verified when the account was created.
            return {id: me.id, email: email || undefined, emailVerified: Boolean(email), displayName: me.displayName}
        }
    }
}

const appleIssuer = "https://appleid.apple.com"

// Apple's client secret is a short lived ES256 JWT signed with the Sign in with Apple key (.p8 contents or a file path).
export function appleClientSecret(settings: {clientId: string; teamId: string; keyId: string; privateKey: string}): string {
    if (!settings.clientId || !settings.teamId || !settings.keyId || !settings.privateKey) {
        return ""
    }
    const key = settings.privateKey.includes("PRIVATE KEY") ? settings.privateKey.replace(/\\n/g, "\n") : readFileSync(settings.privateKey, "utf8")
    const now = Math.floor(Date.now() / 1000)
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
    const unsigned = `${encode({alg: "ES256", kid: settings.keyId})}.${encode({iss: settings.teamId, iat: now, exp: now + 300, aud: appleIssuer, sub: settings.clientId})}`
    const signature = sign("sha256", Buffer.from(unsigned), {key, dsaEncoding: "ieee-p1363"}).toString("base64url")
    return `${unsigned}.${signature}`
}

// Read and validate the claims of the ID token returned by Apple's token endpoint.
export function appleProfileFromIdToken(idToken: string | undefined, clientId: string, nonce: string | undefined, now = Date.now()): OAuthProfile {
    const claims = idTokenClaims<{iss: string; aud: string | string[]; exp: number; nonce: string; sub: string; email: string; email_verified: boolean | string}>(idToken)
    const audience = claims.aud
    const audienceMatches = Array.isArray(audience) ? audience.includes(clientId) : audience === clientId
    if (claims.iss !== appleIssuer || !audienceMatches || !claims.sub || !claims.exp || claims.exp * 1000 < now || !nonce || claims.nonce !== nonce) {
        logger.error("OAuth.fetchProfile", "apple", "Invalid ID token")
        throw createError({statusCode: 502, statusMessage: "Could not read the apple profile"})
    }
    const email = claims.email?.trim() || undefined
    return {id: claims.sub, email, emailVerified: Boolean(email) && (claims.email_verified === true || claims.email_verified === "true")}
}

// Sign in with Apple. Apple has no profile endpoint: the email is in the ID token, and the name is posted
// to the callback on the first authorization only. Requesting the name and email requires `form_post`.
function appleDefinition(): OAuthProviderDefinition {
    const settings = getSettings().auth.apple
    return {
        provider: "apple",
        label: "Apple",
        clientId: settings.clientId,
        clientSecret: appleClientSecret(settings),
        authorizeUrl: `${appleIssuer}/auth/authorize`,
        tokenUrl: `${appleIssuer}/auth/token`,
        scopes: ["name", "email"],
        pkce: false,
        extraAuthorizeParams: {response_mode: "form_post"},
        async fetchProfile(tokens, nonce) {
            return appleProfileFromIdToken(tokens.id_token, settings.clientId, nonce)
        }
    }
}

// Return the provider definition or fail when the provider is unknown or not configured.
export function getOAuthProvider(provider: string): OAuthProviderDefinition {
    const definitions: Record<AuthProvider, () => OAuthProviderDefinition> = {google: googleDefinition, microsoft: microsoftDefinition, apple: appleDefinition}
    const definition = Object.hasOwn(definitions, provider) ? definitions[provider as AuthProvider]() : null
    if (!definition) {
        throw createError({statusCode: 404, statusMessage: "Unknown login provider"})
    }
    if (!definition.clientId || !definition.clientSecret) {
        throw createError({statusCode: 503, statusMessage: `${definition.label} login is not configured`})
    }
    return definition
}

// Providers that can be shown on the login page.
export function enabledProviders(): AuthProvider[] {
    const settings = getSettings().auth
    const result: AuthProvider[] = []
    if (settings.google.clientId) {
        result.push("google")
    }
    if (settings.microsoft.clientId) {
        result.push("microsoft")
    }
    if (settings.apple.clientId) {
        result.push("apple")
    }
    return result
}
