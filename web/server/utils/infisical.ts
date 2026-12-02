import setmeup from "setmeup"

export const infisicalLoadedKeysEnv = "SDT_INFISICAL_LOADED_KEYS"

export async function preloadInfisical(): Promise<void> {
    if (!process.env[infisicalLoadedKeysEnv] && process.env.SDT_INFISICAL_CLIENT_ID) {
        process.env[infisicalLoadedKeysEnv] = JSON.stringify(await loadInfisicalSecrets())
    }
}

// Keep the prefixed keys available to both the preload process and its Nuxt children.
export async function loadInfisicalSecrets(env: Record<string, string | undefined> = process.env): Promise<string[]> {
    const {SDT_INFISICAL_CLIENT_ID: clientId, SDT_INFISICAL_CLIENT_SECRET: clientSecret, SDT_INFISICAL_PROJECT_ID: projectId} = env
    if (!clientId) {
        return []
    }
    if (!clientSecret || !projectId) {
        throw new Error("SDT_INFISICAL_CLIENT_SECRET and SDT_INFISICAL_PROJECT_ID are required when SDT_INFISICAL_CLIENT_ID is set")
    }
    const loaded = (await setmeup.newInstance().loadFromInfisical({
        clientId,
        clientSecret,
        projectId,
        environment: env.SDT_INFISICAL_ENVIRONMENT || "prod",
        secretPath: env.SDT_INFISICAL_SECRET_PATH || "/",
        siteUrl: env.SDT_INFISICAL_SITE_URL || "https://app.infisical.com"
    })) as {SDT?: unknown; CLOUDFLARE?: {API?: {TOKEN?: unknown}}} | null
    const loadedKeys: string[] = []
    function apply(key: string, value: unknown): void {
        if (value === undefined || key.startsWith("SDT_INFISICAL_") || key === "SDT_SETTINGS_DIR") {
            return
        }
        if (value && typeof value === "object" && !Array.isArray(value)) {
            for (const [child, entry] of Object.entries(value)) apply(`${key}_${child}`, entry)
        } else if (!env[key]) {
            env[key] = String(value)
            loadedKeys.push(key)
        }
    }
    if (loaded?.SDT && typeof loaded.SDT === "object" && !Array.isArray(loaded.SDT)) {
        apply("SDT", loaded.SDT)
    }
    const token = loaded?.CLOUDFLARE?.API?.TOKEN
    if (typeof token === "string" || typeof token === "number" || typeof token === "boolean") {
        apply("CLOUDFLARE_API_TOKEN", token)
    }
    delete env.SDT_INFISICAL_CLIENT_SECRET
    return loadedKeys
}
