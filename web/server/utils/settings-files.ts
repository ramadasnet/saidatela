import path from "node:path"
import type setmeup from "setmeup"

// Infisical connection variable, for example SDT_infisical_clientId, else the older SDT_INFISICAL_CLIENT_ID. Empty counts as unset.
function connectionVariable(key: string): string | undefined {
    return process.env[`SDT_infisical_${key}`] || process.env[`SDT_INFISICAL_${key.replace(/[A-Z]/g, "_$&").toUpperCase()}`] || undefined
}

// SetMeUp connection options from the SDT_infisical_* variables, with explicit defaults so SetMeUp never falls back
// to SMU_INFISICAL_* variables. Without a client ID nothing is loaded (see infisicalEnabled).
export function infisicalOptions() {
    return {
        clientId: connectionVariable("clientId"),
        clientSecret: connectionVariable("clientSecret"),
        projectId: connectionVariable("projectId"),
        environment: connectionVariable("environment") || "prod",
        secretPath: connectionVariable("secretPath") || "/",
        siteUrl: connectionVariable("siteUrl") || "https://app.infisical.com"
    }
}

/** Whether the Infisical client ID is set. SetMeUp is only called then, so it can't use SMU_INFISICAL_* credentials. */
export function infisicalEnabled(): boolean {
    return Boolean(infisicalOptions().clientId)
}

/** Whether every required SDT_infisical_* connection variable is set. */
export function infisicalConfigured(): boolean {
    const {clientId, clientSecret, projectId} = infisicalOptions()
    return Boolean(clientId && clientSecret && projectId)
}

export function resolveSettingsDir(): string {
    return path.resolve(process.env.SDT_SETTINGS_DIR || process.cwd())
}

export function loadSettingsFiles(instance: typeof setmeup): void {
    const dir = resolveSettingsDir()
    const env = process.env.APP_ENV || process.env.NODE_ENV || "development"
    instance.readOnly = true
    instance.load(["settings.json", `settings.${env}.json`, "settings.local.json", "settings.secret.json"].map((file) => path.join(dir, file)))
}
