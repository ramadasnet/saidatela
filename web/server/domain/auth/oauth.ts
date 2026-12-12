// Implement the Google / Microsoft / Apple login flow with short-lived PKCE (or nonce) transactions.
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
import {localizedError} from "../../utils/i18n"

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
    const nonce = definition.pkce ? undefined : generateOpaqueToken(24)
    const query = getQuery(event)
    const now = new Date()
    await insertOAuthTransaction({
        _id: createId(),
        provider,
        stateHash: hashSecret(state),
        codeVerifier,
        nonce,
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
    if (nonce) {
        url.searchParams.set("nonce", nonce)
    } else {
        url.searchParams.set("code_challenge", challenge)
        url.searchParams.set("code_challenge_method", "S256")
    }
    for (const [key, value] of Object.entries(definition.extraAuthorizeParams ?? {})) {
        url.searchParams.set(key, value)
    }
    return url.toString()
}

// Exchange an authorization code for the provider tokens.
async function exchangeCode(provider: AuthProvider, code: string, codeVerifier: string): Promise<OAuthTokens> {
    const definition = getOAuthProvider(provider)
    const body = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: callbackUrl(provider),
        client_id: definition.clientId,
        client_secret: definition.clientSecret
    })
    if (definition.pkce) {
        body.set("code_verifier", codeVerifier)
    }
    const response = await fetch(definition.tokenUrl, {method: "POST", headers: {"Content-Type": "application/x-www-form-urlencoded"}, body})
    if (!response.ok) {
        logger.error("OAuth.exchangeCode", provider, `Provider returned status ${response.status}`)
        throw localizedError(502, "server.errors.providerFailed", {provider: definition.label, status: response.status})
    }
    return (await response.json()) as OAuthTokens
}

// Consume the OAuth transaction, find or create the parent account and establish a session.
// `displayName` is the name a provider posts to the callback (Apple, first authorization only).
export async function finishOAuth(event: H3Event, provider: AuthProvider, code: string, state: string, displayName?: string): Promise<string> {
    const transaction = await consumeOAuthTransaction(provider, hashSecret(state), new Date())
    if (!transaction) {
        logger.warn("OAuth.finish", provider, "OAuth transaction is invalid or expired")
        throw localizedError(400, "server.errors.loginSessionExpired")
    }
    const tokens = await exchangeCode(provider, code, transaction.codeVerifier)
    const profile = await getOAuthProvider(provider).fetchProfile(tokens, transaction.nonce)
    profile.displayName ||= displayName
    const user = await findOrCreateUser(identityFromProfile(provider, profile), signupTimezone(event, transaction.timezone))
    // A failed invite acceptance still signs the user in, but sends them to the invite page where accepting shows the real error.
    let inviteFailed = false
    if (transaction.inviteToken) {
        await acceptInvite(user, transaction.inviteToken).catch((error) => {
            inviteFailed = true
            logger.warn("OAuth.finish", `User ${user._id}`, "Invite could not be accepted", error)
        })
    }
    await createSession(event, user._id)
    logger.info("OAuth.finish", provider, `User ${user._id}`)
    if (inviteFailed && transaction.inviteToken) {
        return `/invite?token=${encodeURIComponent(transaction.inviteToken)}`
    }
    return transaction.redirect || "/dashboard"
}
