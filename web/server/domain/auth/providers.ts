// Describe the social login providers (Google, Microsoft, Apple) and how to read a profile from them.
import type {AuthProvider} from "~~/shared/types/domain"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import {appleClientSecret, readAppleIdToken} from "./apple"

export interface OAuthProfile {
    id: string
    email?: string
    emailVerified: boolean
    displayName?: string
    avatarUrl?: string
}

// The token endpoint response; providers identify the user by the access token or the ID token.
export interface OAuthTokens {
    accessToken?: string
    idToken?: string
}

export interface OAuthProviderDefinition {
    provider: AuthProvider
    label: string
    clientId: string
    clientSecret: string
    authorizeUrl: string
    tokenUrl: string
    scopes: string[]
    // Providers like Apple do not support PKCE; the challenge is sent as the OpenID nonce and verified in the ID token instead.
    idTokenNonce?: boolean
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
        extraAuthorizeParams: {prompt: "select_account"},
        async fetchProfile({accessToken}) {
            const info = await fetchJson<{sub: string; email?: string; email_verified?: boolean; name?: string; picture?: string}>("https://openidconnect.googleapis.com/v1/userinfo", accessToken ?? "", "google")
            return {id: info.sub, email: info.email, emailVerified: Boolean(info.email_verified), displayName: info.name, avatarUrl: info.picture}
        }
    }
}

// Microsoft identity platform (personal and work accounts) using Microsoft Graph for the profile.
function microsoftDefinition(): OAuthProviderDefinition {
    const settings = getSettings().auth.microsoft
    const tenant = settings.tenant || "common"
    return {
        provider: "microsoft",
        label: "Microsoft",
        clientId: settings.clientId,
        clientSecret: settings.clientSecret,
        authorizeUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
        tokenUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
        scopes: ["openid", "email", "profile", "User.Read"],
        extraAuthorizeParams: {prompt: "select_account", response_mode: "query"},
        async fetchProfile({accessToken}) {
            const me = await fetchJson<{id: string; mail?: string | null; userPrincipalName?: string; displayName?: string}>("https://graph.microsoft.com/v1.0/me", accessToken ?? "", "microsoft")
            const email = me.mail || (me.userPrincipalName?.includes("@") && !me.userPrincipalName.includes("#EXT#") ? me.userPrincipalName : undefined)
            // Microsoft only returns addresses that belong to the signed in account, so treat them as verified.
            return {id: me.id, email: email || undefined, emailVerified: Boolean(email), displayName: me.displayName}
        }
    }
}

// Sign in with Apple: the Services ID is the client, and the token request is authenticated with a signed ES256 JWT.
// There is no profile endpoint; the user identity is read from the ID token claims.
function appleDefinition(): OAuthProviderDefinition {
    const settings = getSettings().auth.apple
    const configured = Boolean(settings.clientId && settings.teamId && settings.keyId && settings.privateKey)
    return {
        provider: "apple",
        label: "Apple",
        clientId: settings.clientId,
        clientSecret: configured ? appleClientSecret(settings) : "",
        authorizeUrl: "https://appleid.apple.com/auth/authorize",
        tokenUrl: "https://appleid.apple.com/auth/token",
        scopes: ["name", "email"],
        idTokenNonce: true,
        // Apple requires a form_post callback when scopes are requested.
        extraAuthorizeParams: {response_mode: "form_post"},
        async fetchProfile({idToken}, nonce) {
            if (!idToken) {
                throw createError({statusCode: 502, statusMessage: "Apple did not return an ID token"})
            }
            const claims = readAppleIdToken(idToken, {clientId: settings.clientId, nonce})
            return {id: claims.sub, email: claims.email, emailVerified: claims.emailVerified}
        }
    }
}

// Return the provider definition or fail when the provider is unknown or not configured.
export function getOAuthProvider(provider: string): OAuthProviderDefinition {
    const definition = provider === "google" ? googleDefinition() : provider === "microsoft" ? microsoftDefinition() : provider === "apple" ? appleDefinition() : null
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
