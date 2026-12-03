import path from "node:path"
import type setmeup from "setmeup"

// SetMeUp connection options from the SDT_INFISICAL_* variables, with explicit defaults so SetMeUp never falls back
// to SMU_INFISICAL_* variables. Without a client ID nothing is loaded (see infisicalEnabled).
export function infisicalOptions() {
    const {env} = process
    return {
        clientId: env.SDT_INFISICAL_CLIENT_ID,
        clientSecret: env.SDT_INFISICAL_CLIENT_SECRET,
        projectId: env.SDT_INFISICAL_PROJECT_ID,
        environment: env.SDT_INFISICAL_ENVIRONMENT || "prod",
        secretPath: env.SDT_INFISICAL_SECRET_PATH || "/",
        siteUrl: env.SDT_INFISICAL_SITE_URL || "https://app.infisical.com"
    }
}

/** Whether SDT_INFISICAL_CLIENT_ID is set. SetMeUp is only called then, so it can't use SMU_INFISICAL_* credentials. */
export function infisicalEnabled(): boolean {
    return Boolean(process.env.SDT_INFISICAL_CLIENT_ID)
}

/** Whether every required SDT_INFISICAL_* connection variable is set. */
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
