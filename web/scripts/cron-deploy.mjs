// Deploys the Cloudflare cron Worker (cron/) with the app URL, jobs secret and cron triggers from the settings,
// so `jobs.schedules` is the single place to manage schedules. Environment: APP_ENV (production by default).
import {mkdtempSync, rmSync, writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import path from "node:path"
import {cloudflareApiToken, getSettings} from "../server/utils/settings.ts"

const env = process.env.APP_ENV || "production"
const settings = getSettings()
if (!settings.jobs.secret) {
    console.error("[cron] Missing setting jobs.secret")
    process.exit(1)
}

const crons = [...new Set(Object.values(settings.jobs.schedules).filter(Boolean))]
const name = env === "production" ? "saidatela-cron" : `saidatela-cron-${env}`
const secretsDir = mkdtempSync(path.join(tmpdir(), "saidatela-cron-"))
const secretsFile = path.join(secretsDir, "secrets.json")
writeFileSync(secretsFile, JSON.stringify({JOBS_SECRET: settings.jobs.secret}), {mode: 0o600})

// An empty triggers list in wrangler.jsonc removes every schedule when no job has one.
const command = ["bunx", "wrangler@4", "deploy", "--config", "cron/wrangler.jsonc", "--name", name, "--var", `APP_URL:${settings.app.url}`, "--secrets-file", secretsFile, ...crons.flatMap((cron) => ["--triggers", cron])]
console.log(`[cron] Deploying ${name} for ${settings.app.url} with triggers: ${crons.join(", ") || "none"}`)

// Wrangler reads the token from the environment; pass the Infisical one without leaking Infisical credentials.
const token = cloudflareApiToken()
const childEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith("SDT_INFISICAL_")))
if (token) {
    childEnv.CLOUDFLARE_API_TOKEN = token
}

try {
    process.exitCode = await Bun.spawn(command, {stdin: "inherit", stdout: "inherit", stderr: "inherit", env: childEnv}).exited
} finally {
    rmSync(secretsDir, {recursive: true, force: true})
}
