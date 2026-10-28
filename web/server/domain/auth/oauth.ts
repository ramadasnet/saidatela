// Implement the social login flow with short-lived PKCE transactions.
import {createHash} from "node:crypto"
import type {H3Event} from "h3"
import {isValidTimezone} from "~~/shared/time"
import type {AuthProvider} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {consumeOAuthTransaction, insertOAuthTransaction} from "../../data/records"
import {generateOpaqueToken, hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import {acceptInvite, findOrCreateUser, identityFromProfile, signupTimezone} from "../family/account"
import {getOAuthProvider, type OAuthTokens} from "./providers"
import {createSession, normalizeRedirect} from "./session"

// Build the callback URL registered for a provider.
function callbackUrl(provider: AuthProvider): string {
    return `${getSettings().app.url}/api/auth/${provider}/callback`
}

// Create a PKCE OAuth transaction and return the provider authorization URL.
export async function beginOAuth(event: H3Event, provider: AuthProvider): Promise<string> {
    const definition = getOAuthProvider(provider)
    const state = generateOpaqueToken(32)
    const codeVerifier = generateOpaqueToken(48)
    const challenge = createHash("sha256").update(codeVerifier).digest("base64url")
    const query = getQuery(event)
    const now = new Date()
    await insertOAuthTransaction({
        _id: createId(),
        provider,
        stateHash: hashSecret(state),
        codeVerifier,
        nonce: definition.idTokenNonce ? challenge : undefined,
        redirect: normalizeRedirect(query.redirect),
        inviteToken: typeof query.invite === "string" ? query.invite : undefined,
        timezone: typeof query.timezone === "string" && isValidTimezone(query.timezone) ? query.timezone : undefined,
        createdAt: now,
        expiresAt: new Date(now.getTime() + 10 * 60 * 1000)
    })
    logger.info("OAuth.begin", provider)

    const url = new URL(definition.authorizeUrl)
    url.searchParams.set("client_id", definition.clientId)
    url.searchParams.set("redirect_uri", callbackUrl(provider))
    url.searchParams.set("response_type", "code")
    url.searchParams.set("scope", definition.scopes.join(" "))
    url.searchParams.set("state", state)
    if (definition.idTokenNonce) {
        url.searchParams.set("nonce", challenge)
    } else {
        url.searchParams.set("code_challenge", challenge)
        url.searchParams.set("code_challenge_method", "S256")
    }
    for (const [key, value] of Object.entries(definition.extraAuthorizeParams ?? {})) {
        url.searchParams.set(key, value)
    }
    return url.toString()
}

// Exchange an authorization code for provider tokens.
async function exchangeCode(provider: AuthProvider, code: string, codeVerifier: string): Promise<OAuthTokens> {
    const definition = getOAuthProvider(provider)
    const body = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: callbackUrl(provider),
        client_id: definition.clientId,
        client_secret: definition.clientSecret
    })
    // Providers using the ID token nonce do not support PKCE, so there is no verifier to send.
    if (!definition.idTokenNonce) {
        body.set("code_verifier", codeVerifier)
    }
    const response = await fetch(definition.tokenUrl, {method: "POST", headers: {"Content-Type": "application/x-www-form-urlencoded"}, body})
    if (!response.ok) {
        logger.error("OAuth.exchangeCode", provider, `Provider returned status ${response.status}`)
        throw createError({statusCode: 502, statusMessage: `Login with ${definition.label} failed (${response.status})`})
    }
    const token = (await response.json()) as {access_token?: string; id_token?: string}
    if (!token.access_token && !token.id_token) {
        logger.error("OAuth.exchangeCode", provider, "Token response carried no usable token")
        throw createError({statusCode: 502, statusMessage: `Login with ${definition.label} returned no token`})
    }
    return {accessToken: token.access_token, idToken: token.id_token}
}

// Consume the OAuth transaction, find or create the parent account and establish a session.
export async function finishOAuth(event: H3Event, provider: AuthProvider, code: string, state: string, displayNameHint = ""): Promise<string> {
    const transaction = await consumeOAuthTransaction(provider, hashSecret(state), new Date())
    if (!transaction) {
        logger.warn("OAuth.finish", provider, "OAuth transaction is invalid or expired")
        throw createError({statusCode: 400, statusMessage: "Login session is invalid or expired, please try again"})
    }
    const tokens = await exchangeCode(provider, code, transaction.codeVerifier)
    const profile = await getOAuthProvider(provider).fetchProfile(tokens, transaction.nonce)
    // The display name posted by Apple on the first authorization is not part of the ID token claims.
    profile.displayName = profile.displayName || displayNameHint || undefined
    const user = await findOrCreateUser(identityFromProfile(provider, profile), signupTimezone(event, transaction.timezone))
    if (transaction.inviteToken) {
        await acceptInvite(user, transaction.inviteToken).catch((error) => logger.warn("OAuth.finish", `User ${user._id}`, "Invite could not be accepted", error))
    }
    await createSession(event, user._id)
    logger.info("OAuth.finish", provider, `User ${user._id}`)
    return transaction.redirect || "/dashboard"
}
