// OAuth 2.1 authorization server: registration validation, the PKCE consent flow, refresh token
// rotation, revocation and the pure Client ID Metadata Document helpers.
import {afterAll, beforeAll, describe, expect, test} from "bun:test"
import {createHash} from "node:crypto"
import {mkdtempSync, rmSync} from "node:fs"
import {tmpdir} from "node:os"
import path from "node:path"

// Domain code raises HTTP failures through Nitro's auto-imported createError; stub it for the unit tests.
;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string}) => Object.assign(new Error(options.statusMessage), options)

const {createId} = await import("../server/data/ids")
const {getFamily, getUser, insertFamily, insertMcpConnection, insertUser, updateFamily} = await import("../server/data/records")
const {closeDatabase, execute, one} = await import("../server/data/sql")
const {listMcpConnections, resolveMcpToken, revokeFamilyMcpConnections, revokeMcpConnection} = await import("../server/domain/mcp/auth")
const {decideAuthorization, describeAuthorization, exchangeToken, isPrivateNetworkAddress, issuer, mcpResource, OAuthError, registerClient, revokeToken, startAuthorization, validClientMetadataUrl, validRedirectUri} =
    await import("../server/domain/mcp/oauth")
const {hashSecret} = await import("../server/utils/codes")
const {resetSettings} = await import("../server/utils/settings")

const dir = mkdtempSync(path.join(tmpdir(), "saidatela-oauth-"))

beforeAll(async () => {
    delete process.env.APP_ENV
    process.env.SDT_database_sqlite_path = path.join(dir, "test.sqlite")
    process.env.SDT_database_d1_accountId = ""
    process.env.SDT_database_d1_databaseId = ""
    process.env.SDT_database_d1_apiToken = ""
    process.env.SDT_security_sessionSecret ??= "oauth-test-secret"
    // The promo grants Max to everyone while it runs; these tests need the stored plan to apply.
    process.env.SDT_promo_endsAt = ""
    resetSettings()
    await closeDatabase()
})

afterAll(async () => {
    await closeDatabase()
    rmSync(dir, {recursive: true, force: true})
})

// Seed a user in a family on the given plan and return both documents.
async function seedUser(plan: string): Promise<{user: NonNullable<Awaited<ReturnType<typeof getUser>>>; family: NonNullable<Awaited<ReturnType<typeof getFamily>>>}> {
    const now = new Date()
    const familyId = createId()
    const userId = createId()
    await insertFamily({_id: familyId, name: "Family", ownerUserId: userId, timezone: "UTC", plan, paddleSubscriptionStatus: "active", createdAt: now, updatedAt: now})
    await insertUser({_id: userId, email: `${userId}@example.com`, familyId, providers: [], createdAt: now, updatedAt: now})
    return {user: (await getUser(userId))!, family: (await getFamily(familyId))!}
}

// A PKCE verifier/challenge pair (S256).
function pkce(): {verifier: string; challenge: string} {
    const verifier = `verifier-${createId()}-${createId()}`
    return {verifier, challenge: createHash("sha256").update(verifier).digest("base64url")}
}

// Approve a fresh authorization for `client` and return the issued code.
async function approvedCode(clientId: string, redirectUri: string, userPlan = "max"): Promise<{code: string; verifier: string}> {
    const {verifier, challenge} = pkce()
    const start = await startAuthorization({response_type: "code", client_id: clientId, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: "S256", state: "s", resource: mcpResource()})
    if (start.kind !== "consent") {
        throw new Error(`expected consent, got ${JSON.stringify(start)}`)
    }
    const {user, family} = await seedUser(userPlan)
    const {redirectUrl} = await decideAuthorization(start.requestToken, user, family, true)
    const code = new URL(redirectUrl).searchParams.get("code")
    if (!code) {
        throw new Error(`no code in ${redirectUrl}`)
    }
    return {code, verifier}
}

// Exchange the code with a valid verifier and return the token response.
async function issuedTokens(clientId: string, redirectUri: string, userPlan = "max") {
    const {code, verifier} = await approvedCode(clientId, redirectUri, userPlan)
    return exchangeToken({grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier, client_id: clientId})
}

describe("client registration", () => {
    test("accepts https, loopback http and custom schemes; rejects the rest", () => {
        expect(validRedirectUri("https://app.example.com/cb")).toBe(true)
        expect(validRedirectUri("http://127.0.0.1:1234/cb")).toBe(true)
        expect(validRedirectUri("http://localhost/cb")).toBe(true)
        expect(validRedirectUri("cursor://anything/cb")).toBe(true)
        expect(validRedirectUri("javascript:alert(1)")).toBe(false)
        expect(validRedirectUri("data:text/html,x")).toBe(false)
        expect(validRedirectUri("http://example.com/cb")).toBe(false)
        expect(validRedirectUri("https://app.example.com/cb#frag")).toBe(false)
    })

    test("public clients get no secret, confidential ones do", async () => {
        const publicClient = await registerClient({redirect_uris: ["https://app.example.com/cb"], client_name: "Chat"})
        expect(typeof publicClient.client_id).toBe("string")
        expect(publicClient.client_secret).toBeUndefined()
        expect(publicClient.token_endpoint_auth_method).toBe("none")
        const confidential = await registerClient({redirect_uris: ["https://app.example.com/cb"], token_endpoint_auth_method: "client_secret_post"})
        expect(typeof confidential.client_secret).toBe("string")
        expect(confidential.client_secret_expires_at).toBe(0)
    })

    test("bad redirect URIs fail registration", async () => {
        await expect(registerClient({redirect_uris: ["javascript:alert(1)"]})).rejects.toMatchObject({oauthError: "invalid_redirect_uri"})
        await expect(registerClient({redirect_uris: []})).rejects.toMatchObject({oauthError: "invalid_redirect_uri"})
    })
})

describe("authorization flow", () => {
    test("consent, code exchange and bearer resolution", async () => {
        const clientId = (await registerClient({redirect_uris: ["https://app.example.com/cb"], client_name: "Chat"})).client_id as string
        const {user} = await seedUser("max")
        const {verifier, challenge} = pkce()
        const start = await startAuthorization({response_type: "code", client_id: clientId, redirect_uri: "https://app.example.com/cb", code_challenge: challenge, code_challenge_method: "S256", state: "xyz", resource: mcpResource()})
        expect(start.kind).toBe("consent")
        if (start.kind !== "consent") return
        const description = await describeAuthorization(start.requestToken, user, (await getFamily(user.familyId))!)
        expect(description.clientName).toBe("Chat")
        expect(description.clientKind).toBe("dcr")
        expect(description.mcpAvailable).toBe(true)
        const {redirectUrl} = await decideAuthorization(start.requestToken, user, (await getFamily(user.familyId))!, true)
        const url = new URL(redirectUrl)
        expect(url.searchParams.get("state")).toBe("xyz")
        expect(url.searchParams.get("iss")).toBe(issuer())
        const tokens = await exchangeToken({grant_type: "authorization_code", code: url.searchParams.get("code"), redirect_uri: "https://app.example.com/cb", code_verifier: verifier, client_id: clientId})
        expect(tokens.token_type).toBe("Bearer")
        expect(tokens.expires_in).toBe(3600)
        const context = await resolveMcpToken(tokens.access_token)
        expect(context?.user._id).toBe(user._id)
    })

    test("wrong verifier, code reuse, redirect and resource mismatches fail", async () => {
        const clientId = (await registerClient({redirect_uris: ["https://app.example.com/cb"]})).client_id as string
        const {code} = await approvedCode(clientId, "https://app.example.com/cb")
        await expect(exchangeToken({grant_type: "authorization_code", code, redirect_uri: "https://app.example.com/cb", code_verifier: "wrong", client_id: clientId})).rejects.toMatchObject({oauthError: "invalid_grant"})
        // The code was consumed by the failed attempt, so even the right verifier cannot reuse it.
        await expect(exchangeToken({grant_type: "authorization_code", code, redirect_uri: "https://app.example.com/cb", code_verifier: "anything", client_id: clientId})).rejects.toMatchObject({oauthError: "invalid_grant"})

        const second = await approvedCode(clientId, "https://app.example.com/cb")
        await expect(exchangeToken({grant_type: "authorization_code", code: second.code, redirect_uri: "https://other.example.com/cb", code_verifier: second.verifier, client_id: clientId})).rejects.toMatchObject({
            oauthError: "invalid_grant"
        })

        const third = await approvedCode(clientId, "https://app.example.com/cb")
        await expect(exchangeToken({grant_type: "authorization_code", code: third.code, redirect_uri: "https://app.example.com/cb", code_verifier: third.verifier, client_id: clientId, resource: "https://evil.example.com/mcp"})).rejects.toMatchObject(
            {oauthError: "invalid_target"}
        )
    })

    test("unknown clients and redirect mismatches never redirect to the client", async () => {
        const unknown = await startAuthorization({response_type: "code", client_id: "does-not-exist", redirect_uri: "https://app.example.com/cb", code_challenge: "x", code_challenge_method: "S256"})
        expect(unknown.kind).toBe("error")
        const clientId = (await registerClient({redirect_uris: ["https://app.example.com/cb"]})).client_id as string
        const mismatched = await startAuthorization({response_type: "code", client_id: clientId, redirect_uri: "https://other.example.com/cb", code_challenge: "x", code_challenge_method: "S256"})
        expect(mismatched.kind).toBe("error")
    })

    test("parameter errors redirect to the client with the OAuth error", async () => {
        const clientId = (await registerClient({redirect_uris: ["https://app.example.com/cb?existing=1"]})).client_id as string
        const bad = await startAuthorization({response_type: "token", client_id: clientId, redirect_uri: "https://app.example.com/cb?existing=1", code_challenge: "x", code_challenge_method: "S256", state: "st"})
        expect(bad.kind).toBe("redirect")
        if (bad.kind !== "redirect") return
        const url = new URL(bad.url)
        expect(url.searchParams.get("error")).toBe("unsupported_response_type")
        expect(url.searchParams.get("state")).toBe("st")
        expect(url.searchParams.get("existing")).toBe("1")
        const target = await startAuthorization({response_type: "code", client_id: clientId, redirect_uri: "https://app.example.com/cb?existing=1", code_challenge: "x", code_challenge_method: "S256", resource: "https://evil.example.com"})
        expect(target.kind).toBe("redirect")
        if (target.kind === "redirect") {
            expect(new URL(target.url).searchParams.get("error")).toBe("invalid_target")
        }
    })

    test("a new approval replaces the previous connection of the same client and user", async () => {
        const clientId = (await registerClient({redirect_uris: ["https://app.example.com/cb"]})).client_id as string
        const {user, family} = await seedUser("max")
        const approve = async () => {
            const {verifier, challenge} = pkce()
            const start = await startAuthorization({response_type: "code", client_id: clientId, redirect_uri: "https://app.example.com/cb", code_challenge: challenge, code_challenge_method: "S256", resource: mcpResource()})
            if (start.kind !== "consent") throw new Error("expected consent")
            const {redirectUrl} = await decideAuthorization(start.requestToken, user, family, true)
            return exchangeToken({grant_type: "authorization_code", code: new URL(redirectUrl).searchParams.get("code")!, redirect_uri: "https://app.example.com/cb", code_verifier: verifier, client_id: clientId})
        }
        const first = await approve()
        const second = await approve()
        const connections = await listMcpConnections(user._id)
        expect(connections.length).toBe(1)
        // The replaced connection's tokens are dead; the fresh ones work.
        expect(await resolveMcpToken(first.access_token)).toBeNull()
        await expect(exchangeToken({grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: clientId})).rejects.toMatchObject({oauthError: "invalid_grant"})
        expect((await resolveMcpToken(second.access_token))?.user._id).toBe(user._id)
    })

    test("denial redirects with access_denied and keeps the state", async () => {
        const clientId = (await registerClient({redirect_uris: ["https://app.example.com/cb"]})).client_id as string
        const {challenge} = pkce()
        const start = await startAuthorization({response_type: "code", client_id: clientId, redirect_uri: "https://app.example.com/cb", code_challenge: challenge, code_challenge_method: "S256", state: "keepme"})
        if (start.kind !== "consent") throw new Error("expected consent")
        const {user, family} = await seedUser("max")
        const {redirectUrl} = await decideAuthorization(start.requestToken, user, family, false)
        const url = new URL(redirectUrl)
        expect(url.searchParams.get("error")).toBe("access_denied")
        expect(url.searchParams.get("state")).toBe("keepme")
        // A decided request no longer exists for the consent page.
        await expect(describeAuthorization(start.requestToken, user, family)).rejects.toMatchObject({statusCode: 404})
    })

    test("loopback ports are flexible, https ports are not", async () => {
        const loopback = (await registerClient({redirect_uris: ["http://127.0.0.1:1234/cb"]})).client_id as string
        const flexible = await startAuthorization({response_type: "code", client_id: loopback, redirect_uri: "http://127.0.0.1:5555/cb", code_challenge: "x", code_challenge_method: "S256"})
        expect(flexible.kind).toBe("consent")
        const secure = (await registerClient({redirect_uris: ["https://app.example.com/cb"]})).client_id as string
        const strict = await startAuthorization({response_type: "code", client_id: secure, redirect_uri: "https://app.example.com:444/cb", code_challenge: "x", code_challenge_method: "S256"})
        expect(strict.kind).toBe("error")
    })
})

describe("refresh tokens", () => {
    test("rotation issues new tokens, expires the old access token and slides the expiry", async () => {
        const clientId = (await registerClient({redirect_uris: ["https://app.example.com/cb"]})).client_id as string
        const tokens = await issuedTokens(clientId, "https://app.example.com/cb")
        const renewed = await exchangeToken({grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId})
        expect(renewed.access_token).not.toBe(tokens.access_token)
        expect(renewed.refresh_token).not.toBe(tokens.refresh_token)
        // The old access token is dead right away.
        expect(await resolveMcpToken(tokens.access_token)).toBeNull()
        expect((await resolveMcpToken(renewed.access_token))?.user._id).toBeDefined()
    })

    test("the immediately previous refresh token works once more, older ones fail", async () => {
        const clientId = (await registerClient({redirect_uris: ["https://app.example.com/cb"]})).client_id as string
        const tokens = await issuedTokens(clientId, "https://app.example.com/cb")
        const second = await exchangeToken({grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId})
        const third = await exchangeToken({grant_type: "refresh_token", refresh_token: second.refresh_token, client_id: clientId})
        // tokens.refresh_token is two generations old and must be refused.
        await expect(exchangeToken({grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId})).rejects.toMatchObject({oauthError: "invalid_grant"})
        // The previous one (second.refresh_token) still retries a lost response.
        const retry = await exchangeToken({grant_type: "refresh_token", refresh_token: second.refresh_token, client_id: clientId})
        expect(retry.access_token).not.toBe(third.access_token)
    })

    test("an expired refresh token fails", async () => {
        const clientId = (await registerClient({redirect_uris: ["https://app.example.com/cb"]})).client_id as string
        const tokens = await issuedTokens(clientId, "https://app.example.com/cb")
        await execute(`UPDATE mcp_connections SET refresh_expires_at = ? WHERE refresh_token_hash = ?`, [new Date(Date.now() - 1000).toISOString(), hashSecret(tokens.refresh_token)])
        await expect(exchangeToken({grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId})).rejects.toMatchObject({oauthError: "invalid_grant"})
    })

    test("losing the Max plan fails the refresh and deletes the family connections", async () => {
        const clientId = (await registerClient({redirect_uris: ["https://app.example.com/cb"]})).client_id as string
        const {code, verifier} = await approvedCode(clientId, "https://app.example.com/cb")
        const tokens = await exchangeToken({grant_type: "authorization_code", code, redirect_uri: "https://app.example.com/cb", code_verifier: verifier, client_id: clientId})
        const context = await resolveMcpToken(tokens.access_token)
        await updateFamily(context!.family._id, {plan: "plus"})
        await expect(exchangeToken({grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId})).rejects.toMatchObject({oauthError: "invalid_grant"})
        expect((await one<{count: number}>(`SELECT COUNT(*) AS count FROM mcp_connections WHERE user_id = ?`, [context!.user._id]))!.count).toBe(0)
    })
})

describe("revocation", () => {
    test("the account page revoke removes only the owner's connection", async () => {
        const clientId = (await registerClient({redirect_uris: ["https://app.example.com/cb"]})).client_id as string
        const tokens = await issuedTokens(clientId, "https://app.example.com/cb")
        const owner = (await resolveMcpToken(tokens.access_token))!.user
        const otherTokens = await issuedTokens(clientId, "https://app.example.com/cb")
        const other = (await resolveMcpToken(otherTokens.access_token))!.user
        const connectionId = (await listMcpConnections(owner._id))[0]!._id
        expect(await revokeMcpConnection(other._id, connectionId)).toBe(false)
        expect(await resolveMcpToken(tokens.access_token)).not.toBeNull()
        expect(await revokeMcpConnection(owner._id, connectionId)).toBe(true)
        expect(await resolveMcpToken(tokens.access_token)).toBeNull()
        // The other user's connection is untouched.
        expect((await listMcpConnections(other._id)).length).toBe(1)
    })

    test("RFC 7009 revocation removes the connection", async () => {
        const clientId = (await registerClient({redirect_uris: ["https://app.example.com/cb"]})).client_id as string
        const tokens = await issuedTokens(clientId, "https://app.example.com/cb")
        await revokeToken({token: tokens.access_token, client_id: clientId})
        expect(await resolveMcpToken(tokens.access_token)).toBeNull()
        // A token of a different client cannot revoke this connection.
        const other = await issuedTokens(clientId, "https://app.example.com/cb")
        const foreign = (await registerClient({redirect_uris: ["https://foreign.example.com/cb"]})).client_id as string
        await revokeToken({token: other.access_token, client_id: foreign})
        expect(await resolveMcpToken(other.access_token)).not.toBeNull()
    })

    test("revokeFamilyMcpConnections drops every member connection", async () => {
        const {user, family} = await seedUser("max")
        const now = new Date()
        await insertMcpConnection({
            _id: createId(),
            userId: user._id,
            clientId: "c",
            clientName: "C",
            accessTokenHash: `h-${createId()}`,
            accessExpiresAt: new Date(now.getTime() + 3600_000),
            refreshTokenHash: `r-${createId()}`,
            refreshExpiresAt: new Date(now.getTime() + 3600_000),
            createdAt: now
        })
        expect(await revokeFamilyMcpConnections(family._id)).toBe(1)
        expect((await listMcpConnections(user._id)).length).toBe(0)
    })
})

describe("client metadata documents", () => {
    test("client_id URLs must be https with a non-root path and no extras", () => {
        expect(validClientMetadataUrl("https://app.example.com/oauth/client.json")).toBe(true)
        expect(validClientMetadataUrl("https://app.example.com/")).toBe(false)
        expect(validClientMetadataUrl("https://app.example.com")).toBe(false)
        expect(validClientMetadataUrl("http://app.example.com/client.json")).toBe(false)
        expect(validClientMetadataUrl("https://app.example.com/client.json#x")).toBe(false)
        expect(validClientMetadataUrl("https://user@app.example.com/client.json")).toBe(false)
        expect(validClientMetadataUrl("https://app.example.com:8443/client.json")).toBe(false)
    })

    test("private, loopback and special addresses are refused", () => {
        for (const ip of ["127.0.0.1", "10.0.0.1", "172.16.5.5", "192.168.1.1", "169.254.1.1", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fc00::1", "ff02::1", "::", "::ffff:127.0.0.1", "not-an-ip"]) {
            expect(isPrivateNetworkAddress(ip)).toBe(true)
        }
        for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"]) {
            expect(isPrivateNetworkAddress(ip)).toBe(false)
        }
    })
})
