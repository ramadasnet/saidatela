import path from "node:path"
import type setmeup from "setmeup"

export function resolveSettingsDir(): string {
    return path.resolve(process.env.SDT_SETTINGS_DIR || process.cwd())
}

export function loadSettingsFiles(instance: typeof setmeup): void {
    const dir = resolveSettingsDir()
    const env = process.env.APP_ENV || process.env.NODE_ENV || "development"
    instance.readOnly = true
    instance.load(["settings.json", `settings.${env}.json`, "settings.local.json", "settings.secret.json"].map((file) => path.join(dir, file)))
}
