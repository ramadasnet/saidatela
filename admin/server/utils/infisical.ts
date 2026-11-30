// Read and write the secrets of the Infisical environment the web app loads at startup (REST API v4).
// Kept free of settings imports: server/preload.ts calls captureInfisicalConnection before settings are read.

export interface InfisicalConnection {
    clientId: string
    clientSecret: string
    projectId: string
    environment: string
    secretPath: string
    siteUrl: string
}

interface InfisicalSecret {
    secretKey: string
    secretValue: string
}

const stateKey = Symbol.for("saidatela.admin.infisical")
const state = globalThis as typeof globalThis & {[stateKey]?: InfisicalConnection | null}
let token: {value: string; expiresAt: number} | undefined

/** Keep the Infisical connection from the environment before the secrets loader deletes the client secret. */
export function captureInfisicalConnection(env: Record<string, string | undefined> = process.env): void {
    const {SDT_INFISICAL_CLIENT_ID: clientId, SDT_INFISICAL_CLIENT_SECRET: clientSecret, SDT_INFISICAL_PROJECT_ID: projectId} = env
    state[stateKey] =
        clientId && clientSecret && projectId
            ? {clientId, clientSecret, projectId, environment: env.SDT_INFISICAL_ENVIRONMENT || "prod", secretPath: env.SDT_INFISICAL_SECRET_PATH || "/", siteUrl: env.SDT_INFISICAL_SITE_URL || "https://app.infisical.com"}
            : null
}

/** The captured connection, or null when the admin runs without Infisical. */
export function infisicalConnection(): InfisicalConnection | null {
    return state[stateKey] ?? null
}

function requireConnection(): InfisicalConnection {
    const connection = infisicalConnection()
    if (!connection) {
        throw new Error("Infisical is not configured")
    }
    return connection
}

// Call the Infisical API with a cached Universal Auth access token. Response bodies are never logged (they hold secrets).
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const connection = requireConnection()
    if (!token || token.expiresAt <= Date.now()) {
        const login = await fetch(new URL("/api/v1/auth/universal-auth/login", connection.siteUrl), {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({clientId: connection.clientId, clientSecret: connection.clientSecret}),
            signal: AbortSignal.timeout(10_000)
        })
        if (!login.ok) {
            throw new Error(`Infisical login failed (${login.status})`)
        }
        const {accessToken, expiresIn} = (await login.json()) as {accessToken: string; expiresIn?: number}
        token = {value: accessToken, expiresAt: Date.now() + Math.max(60, (expiresIn ?? 600) - 60) * 1000}
    }
    const response = await fetch(new URL(path, connection.siteUrl), {
        method,
        headers: {Authorization: `Bearer ${token.value}`, ...(body ? {"Content-Type": "application/json"} : {})},
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000)
    })
    if (response.status === 401) {
        token = undefined
    }
    if (!response.ok) {
        const error = new Error(`Infisical ${method} ${path.split("?")[0]} failed (${response.status})`) as Error & {status: number}
        error.status = response.status
        throw error
    }
    return (await response.json()) as T
}

/**
 * Secrets visible to the web app in the configured environment and path, imports included.
 * @returns Secret values by name; secrets defined in the path win over imported ones, like the web loader.
 */
export async function readInfisicalSecrets(): Promise<Map<string, string>> {
    const connection = requireConnection()
    const query = new URLSearchParams({projectId: connection.projectId, environment: connection.environment, secretPath: connection.secretPath})
    const {secrets, imports = []} = await request<{secrets: InfisicalSecret[]; imports?: {secrets: InfisicalSecret[]}[]}>("GET", `/api/v4/secrets?${query}`)
    return new Map([...imports.flatMap((item) => item.secrets), ...secrets].map((secret) => [secret.secretKey, secret.secretValue]))
}

/** Create or update secrets in the configured path. */
export async function upsertInfisicalSecrets(values: Record<string, string>): Promise<void> {
    const entries = Object.entries(values)
    if (!entries.length) {
        return
    }
    const connection = requireConnection()
    await request("PATCH", "/api/v4/secrets/batch", {
        projectId: connection.projectId,
        environment: connection.environment,
        secretPath: connection.secretPath,
        mode: "upsert",
        secrets: entries.map(([secretKey, secretValue]) => ({secretKey, secretValue}))
    })
}

/** Delete a secret from the configured path. A secret that is already gone is not an error. */
export async function deleteInfisicalSecret(name: string): Promise<void> {
    const connection = requireConnection()
    try {
        await request("DELETE", `/api/v4/secrets/${encodeURIComponent(name)}`, {projectId: connection.projectId, environment: connection.environment, secretPath: connection.secretPath})
    } catch (error) {
        if ((error as {status?: number}).status !== 404) {
            throw error
        }
    }
}
