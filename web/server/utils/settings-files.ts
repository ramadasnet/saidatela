import path from "node:path"
import type setmeup from "setmeup"

// SetMeUp connection options from the SDT_INFISICAL_* variables. Without a client ID SetMeUp loads nothing.
export function infisicalOptions() {
    const {env} = process
    return {
        clientId: env.SDT_INFISICAL_CLIENT_ID,
        clientSecret: env.SDT_INFISICAL_CLIENT_SECRET,
        projectId: env.SDT_INFISICAL_PROJECT_ID,
        environment: env.SDT_INFISICAL_ENVIRONMENT,
        secretPath: env.SDT_INFISICAL_SECRET_PATH,
        siteUrl: env.SDT_INFISICAL_SITE_URL
    }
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
