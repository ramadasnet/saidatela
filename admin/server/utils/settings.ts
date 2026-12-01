// Settings editor backed by Infisical. Each editable key maps to the `SDT_<path>` secret the web app loads at startup.
// Values are validated against the web settings schema before they are written, secrets never leave the server, and
// the admin applies saved values to itself right away (the web app on its next start).
import path from "node:path"
import {createError, readValidatedBody, type H3Event} from "h3"
import setmeup from "setmeup"
import {z} from "zod"
import {refreshPlanPrices, resetPaddle} from "../../../web/server/domain/billing/paddle"
import {infisicalLoadedKeysEnv} from "../../../web/server/utils/infisical"
import {hashSecret} from "../../../web/server/utils/codes"
import logger from "../../../web/server/utils/logger"
import {getSettings, resetSettings, resolveSettingsDir, settingsSchema} from "../../../web/server/utils/settings"
import type {SettingField, SettingGroup, SettingsResponse, SettingType} from "../../shared/contracts"
import {deleteInfisicalSecret, infisicalConnection, readInfisicalSecrets, upsertInfisicalSecrets} from "./infisical"
import {audited} from "./store"

interface FieldDefinition {
    key: string
    label: string
    type?: SettingType
    secret?: boolean
    hint?: string
    options?: string[]
}

interface GroupDefinition {
    id: string
    label: string
    description: string
    fields: FieldDefinition[]
}

const planFields = (plan: "free" | "plus" | "max"): FieldDefinition[] => [
    {key: `plans.${plan}.priceEur`, label: "Yearly price (EUR)", type: "number", hint: plan === "free" ? undefined : "Fallback only: the live Paddle price wins once loaded"},
    {key: `plans.${plan}.parents`, label: "Guardians", type: "number"},
    {key: `plans.${plan}.children`, label: "Children", type: "number"},
    {key: `plans.${plan}.devicesPerChild`, label: "Devices per child", type: "number"},
    {key: `plans.${plan}.customSchedules`, label: "Custom schedules", type: "boolean"},
    {key: `plans.${plan}.locationSchedules`, label: "Location schedules", type: "boolean"},
    {key: `plans.${plan}.autoLocation`, label: "Automatic location", type: "boolean"},
    {key: `plans.${plan}.aiAdvice`, label: "AI advice", type: "boolean"},
    {key: `plans.${plan}.mcp`, label: "MCP access", type: "boolean"},
    ...(plan === "free"
        ? []
        : [
              {key: `plans.${plan}.paddleProductId`, label: "Paddle product ID", hint: "pro_..."},
              {key: `plans.${plan}.paddlePriceId`, label: "Paddle yearly price ID", hint: "pri_..."}
          ])
]

// Curated, important keys only. Bootstrap values (database credentials, the session secret, the admin allow list) stay
// with the deployment: editing them here could lock everyone out or sign every parent out.
const groups: GroupDefinition[] = [
    {
        id: "billing",
        label: "Billing",
        description: "Paddle (merchant of record) credentials.",
        fields: [
            {key: "paddle.apiKey", label: "API key", secret: true},
            {key: "paddle.clientToken", label: "Client-side token"},
            {key: "paddle.webhookSecret", label: "Webhook signing secret", secret: true},
            {key: "paddle.environment", label: "Environment", type: "select", options: ["sandbox", "production"]}
        ]
    },
    {id: "plan-free", label: "Free plan", description: "Limits of the Free plan.", fields: planFields("free")},
    {id: "plan-plus", label: "Plus plan", description: "Limits, fallback price and Paddle product of the Plus plan.", fields: planFields("plus")},
    {id: "plan-max", label: "Max plan", description: "Limits, fallback price and Paddle product of the Max plan.", fields: planFields("max")},
    {
        id: "promo",
        label: "Promotion",
        description: "Plan given for free to families that sign up while Paddle billing is not configured.",
        fields: [
            {key: "promo.plan", label: "Promo plan", type: "select", options: ["plus", "max"]},
            {key: "promo.endsAt", label: "Promo ends at", type: "datetime", hint: "ISO instant with offset, e.g. 2027-01-31T23:59:59+01:00. Empty disables the signup promo"}
        ]
    },
    {
        id: "auth",
        label: "Sign-in",
        description: "OAuth clients of the parents dashboard and session lifetimes.",
        fields: [
            {key: "auth.google.clientId", label: "Google client ID"},
            {key: "auth.google.clientSecret", label: "Google client secret", secret: true},
            {key: "auth.microsoft.clientId", label: "Microsoft client ID"},
            {key: "auth.microsoft.clientSecret", label: "Microsoft client secret", secret: true},
            {key: "auth.apple.clientId", label: "Apple Services ID"},
            {key: "auth.apple.teamId", label: "Apple team ID"},
            {key: "auth.apple.keyId", label: "Apple key ID"},
            {key: "auth.apple.privateKey", label: "Apple private key", secret: true, type: "text", hint: "Contents of the .p8 file"},
            {key: "auth.sessionDays", label: "Session lifetime (days)", type: "number"},
            {key: "auth.magicLinkMinutes", label: "Magic link lifetime (minutes)", type: "number"},
            {key: "auth.inviteDays", label: "Invite lifetime (days)", type: "number"}
        ]
    },
    {
        id: "mail",
        label: "Email",
        description: "SMTP server for magic links, invitations and time request emails.",
        fields: [
            {key: "mail.host", label: "Host"},
            {key: "mail.port", label: "Port", type: "number"},
            {key: "mail.secure", label: "TLS", type: "boolean"},
            {key: "mail.user", label: "Username"},
            {key: "mail.password", label: "Password", secret: true},
            {key: "mail.from", label: "From address", hint: "Name <address@domain>"}
        ]
    },
    {
        id: "ai",
        label: "AI advisor",
        description: "OpenAI-compatible provider of the child recommendations.",
        fields: [
            {key: "ai.baseUrl", label: "Base URL", type: "url"},
            {key: "ai.apiKey", label: "API key", secret: true},
            {key: "ai.model", label: "Model"},
            {key: "ai.lookbackDays", label: "Lookback (days)", type: "number"},
            {key: "ai.adviceWeekday", label: "Advice weekday", type: "select", options: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]},
            {key: "ai.adviceTime", label: "Advice time", hint: "HH:MM up to 23:00, in the family timezone"},
            {key: "ai.adviceInactiveWeeks", label: "Turn off after inactivity (weeks)", type: "number"},
            {key: "ai.timeoutMs", label: "Timeout (ms)", type: "number"}
        ]
    },
    {
        id: "integrations",
        label: "Push and maps",
        description: "Firebase Cloud Messaging for push hints, Mapbox and Google for maps and reverse geocoding.",
        fields: [
            {key: "firebase.projectId", label: "Firebase project ID"},
            {key: "firebase.serviceAccount", label: "Firebase service account", secret: true, type: "text", hint: "Service account JSON"},
            {key: "mapbox.token", label: "Mapbox token", secret: true, hint: "Public token; the dashboard map reads it at build time"},
            {key: "mapbox.style", label: "Mapbox style"},
            {key: "google.geocoding.apiKey", label: "Google Geocoding API key", secret: true}
        ]
    },
    {
        id: "app",
        label: "Application",
        description: "Support contacts and child app downloads.",
        fields: [
            {key: "app.supportEmail", label: "Support email", type: "email"},
            {key: "app.ragpulseUrl", label: "RAGPulse chat URL", type: "url"},
            {key: "app.ragpulseProjectId", label: "RAGPulse project ID", hint: "Empty shows the support email instead of the chat"},
            {key: "app.downloads.android", label: "Android download", type: "url", hint: "APK file"},
            {key: "app.downloads.ios", label: "iOS download", type: "url", hint: "TestFlight or App Store link"},
            {key: "app.downloads.macos", label: "macOS download", type: "url"},
            {key: "app.downloads.windows", label: "Windows download", type: "url", hint: "Installer (.exe)"}
        ]
    },
    {
        id: "devices",
        label: "Devices and screen time",
        description: "Device cadence and retention, and the screen time defaults of new children.",
        fields: [
            {key: "devices.heartbeatSeconds", label: "Heartbeat (seconds)", type: "number"},
            {key: "devices.idleHeartbeatMinutes", label: "Idle heartbeat (minutes)", type: "number"},
            {key: "devices.offlineAfterMinutes", label: "Offline after (minutes)", type: "number"},
            {key: "devices.pairingCodeMinutes", label: "Pairing code lifetime (minutes)", type: "number"},
            {key: "devices.eventsRetentionDays", label: "Timeline retention (days)", type: "number"},
            {key: "devices.usageRetentionDays", label: "Usage retention (days)", type: "number"},
            {key: "screenTime.defaultDailyLimitMinutes", label: "Default daily limit (minutes)", type: "number"},
            {key: "screenTime.extraTimePresets", label: "Extra time presets (minutes)", type: "list"},
            {key: "screenTime.reactivatePresets", label: "Protection pause presets (minutes)", type: "list"},
            {key: "screenTime.timeRequestExpiryMinutes", label: "Time request expiry (minutes)", type: "number"}
        ]
    },
    {
        id: "operations",
        label: "Operations",
        description: "Scheduled jobs, rate limiting, logging and the admin site.",
        fields: [
            {key: "jobs.secret", label: "Jobs bearer token", secret: true, hint: "Shared with the cron Worker: run make cron-deploy after changing it"},
            {key: "jobs.schedules.promoExpiry", label: "promoExpiry schedule", hint: "Cron expression (UTC); empty disables. Run make cron-deploy after changing it"},
            {key: "jobs.schedules.aiAdvice", label: "aiAdvice schedule", hint: "Cron expression (UTC), hourly so every family timezone gets its advice on time; empty disables. Run make cron-deploy after changing it"},
            {key: "rateLimit.enabled", label: "Rate limiting", type: "boolean"},
            {key: "logging.level", label: "Log level", type: "select", options: ["debug", "info", "warn", "error"]},
            {key: "admin.sessionHours", label: "Admin session (hours)", type: "number"},
            {key: "admin.supportAccessDays", label: "Support access consent (days)", type: "number", hint: "How long a parent's consent lasts"}
        ]
    }
]

const fields = new Map(groups.flatMap((group) => group.fields).map((field) => [field.key, field]))
const envName = (key: string) => `SDT_${key.replaceAll(".", "_")}`

function getPath(tree: unknown, key: string): unknown {
    return key.split(".").reduce<unknown>((node, part) => (node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined), tree)
}

function setPath(tree: Record<string, unknown>, key: string, value: unknown): void {
    const parts = key.split(".")
    const last = parts.pop()!
    let node = tree
    for (const part of parts) {
        node = (node[part] ??= {}) as Record<string, unknown>
    }
    node[last] = value
}

function asText(value: unknown): string {
    return Array.isArray(value) ? value.join(", ") : value === undefined || value === null ? "" : String(value)
}

// Keys the preload copied from Infisical into the environment; the rest of the SDT_ variables came with the deployment.
function infisicalLoadedKeys(): Set<string> {
    try {
        return new Set(JSON.parse(process.env[infisicalLoadedKeysEnv] || "[]") as string[])
    } catch {
        return new Set()
    }
}

// Value from the deployment environment (not from Infisical), which the web app keeps over Infisical.
function deploymentValue(key: string): string | undefined {
    const name = envName(key)
    return infisicalLoadedKeys().has(name) ? undefined : process.env[name]
}

/**
 * Raw settings tree the web app would load: files and the startup environment, then for every editable key the
 * deployment variable, else the given Infisical value, else the files (stale startup Infisical values are replaced).
 * A separate SetMeUp instance keeps the cached application settings untouched.
 */
function composeSettings(stored: Map<string, string>): Record<string, unknown> {
    const dir = resolveSettingsDir()
    const env = process.env.APP_ENV || process.env.NODE_ENV || "development"
    const instance = setmeup.newInstance()
    instance.readOnly = true
    instance.load(["settings.json", `settings.${env}.json`, "settings.local.json", "settings.secret.json"].map((file) => path.join(dir, file)))
    const files = structuredClone(instance.settings) as Record<string, unknown>
    instance.loadFromEnv("SDT")
    const tree = structuredClone(instance.settings) as Record<string, unknown>
    for (const key of fields.keys()) {
        const value = deploymentValue(key) ?? stored.get(envName(key))
        setPath(tree, key, value !== undefined ? value : structuredClone(getPath(files, key)))
    }
    return tree
}

// Validation messages per editable key; issues outside the editable keys belong to the deployment.
function validate(tree: Record<string, unknown>): Record<string, string> {
    const result = settingsSchema.safeParse(tree)
    const errors: Record<string, string> = {}
    if (result.success) {
        return errors
    }
    for (const issue of result.error.issues) {
        const issuePath = issue.path.join(".")
        const key = [...fields.keys()].find((name) => issuePath === name || issuePath.startsWith(`${name}.`))
        if (key && !errors[key]) {
            errors[key] = issue.message
        }
    }
    return errors
}

// Fingerprint of the stored editable values, so concurrent editors get a 409 instead of overwriting each other.
function revisionOf(stored: Map<string, string>): string | null {
    const entries = [...fields.keys()].map((key) => [key, stored.get(envName(key))]).filter(([, value]) => value !== undefined)
    return entries.length ? hashSecret(`admin-settings:${JSON.stringify(entries)}`) : null
}

function view(stored: Map<string, string> | null): SettingsResponse {
    const connection = infisicalConnection()
    const values = stored ?? new Map<string, string>()
    const tree = composeSettings(values)
    const errors = validate(tree)
    return {
        available: stored !== null,
        environment: connection?.environment ?? "",
        secretPath: connection?.secretPath ?? "",
        revision: revisionOf(values),
        groups: groups.map((group): SettingGroup => ({
            id: group.id,
            label: group.label,
            description: group.description,
            fields: group.fields.map((definition): SettingField => {
                const env = envName(definition.key)
                const text = asText(getPath(tree, definition.key))
                const source = deploymentValue(definition.key) !== undefined ? "environment" : values.has(env) ? "infisical" : "default"
                return {
                    key: definition.key,
                    env,
                    label: definition.label,
                    ...(definition.hint || source === "environment" ? {hint: [definition.hint, source === "environment" ? "Set in the admin deployment environment, which takes precedence over Infisical" : ""].filter(Boolean).join(". ")} : {}),
                    type: definition.type ?? "string",
                    ...(definition.options ? {options: definition.options} : {}),
                    secret: Boolean(definition.secret),
                    value: definition.secret ? null : text,
                    configured: text !== "",
                    source,
                    ...(errors[definition.key] && source === "infisical" ? {invalid: errors[definition.key]} : {})
                }
            })
        }))
    }
}

/** Current editable settings. Without an Infisical connection the effective values are shown read-only. */
export async function getSettingsView(): Promise<SettingsResponse> {
    if (!infisicalConnection()) {
        return view(null)
    }
    try {
        return view(await readInfisicalSecrets())
    } catch (error) {
        throw createError({statusCode: 502, statusMessage: error instanceof Error ? error.message : "Infisical could not be reached"})
    }
}

const updateSchema = z.object({
    revision: z.string().max(200).nullable(),
    changes: z.record(z.string(), z.string().max(16_384).nullable()).refine((changes) => Object.keys(changes).length > 0, "Nothing to change")
})

let pending: Promise<unknown> = Promise.resolve()

/**
 * Validate and save changes to Infisical (null deletes the secret), then apply them to the admin's own settings.
 * Updates run one at a time and fail with 409 when the stored values changed since the editor loaded them.
 */
export async function updateSettings(event: H3Event): Promise<SettingsResponse> {
    if (!infisicalConnection()) {
        throw createError({statusCode: 503, statusMessage: "Infisical is not configured for the admin"})
    }
    const update = await readValidatedBody(event, updateSchema.parse)
    const unknown = Object.keys(update.changes).filter((key) => !fields.has(key))
    if (unknown.length) {
        throw createError({statusCode: 400, statusMessage: `Unknown settings: ${unknown.join(", ")}`})
    }
    const run = pending.then(async () => {
        const stored = await readInfisicalSecrets()
        if (revisionOf(stored) !== update.revision) {
            throw createError({statusCode: 409, statusMessage: "Settings changed since you opened the editor. Reload and try again."})
        }
        const next = new Map(stored)
        const invalid: Record<string, string> = {}
        for (const [key, value] of Object.entries(update.changes)) {
            if (value === null) {
                next.delete(envName(key))
            } else if (fields.get(key)?.type !== "text" && value.trim() !== value) {
                invalid[key] = "Remove the leading or trailing spaces"
            } else {
                next.set(envName(key), value)
            }
        }
        const errors = {...validate(composeSettings(next)), ...invalid}
        const failed = Object.fromEntries(Object.entries(errors).filter(([key]) => key in update.changes))
        if (Object.keys(failed).length) {
            throw createError({statusCode: 400, statusMessage: `Invalid setting: ${Object.keys(failed).join(", ")}`, data: {fields: failed}})
        }
        const upserts = Object.fromEntries(
            Object.entries(update.changes)
                .filter((entry): entry is [string, string] => entry[1] !== null)
                .map(([key, value]) => [envName(key), value])
        )
        const deletions = Object.entries(update.changes).filter(([, value]) => value === null)
        // Names and actions only: the audit log never stores setting values.
        await audited(event, "settings.update", infisicalConnection()!.environment, {set: Object.keys(upserts), removed: deletions.map(([key]) => envName(key))}, async () => {
            await upsertInfisicalSecrets(upserts)
            for (const [key] of deletions) {
                await deleteInfisicalSecret(envName(key))
            }
        })
        const saved = await readInfisicalSecrets()
        applyToAdmin(saved)
        return view(saved)
    })
    pending = run.catch(() => undefined)
    return run
}

// Mirror the saved values in this process's environment and reload its settings, like a restart would.
function applyToAdmin(saved: Map<string, string>): void {
    const previous = getSettings()
    const loaded = infisicalLoadedKeys()
    for (const key of fields.keys()) {
        const name = envName(key)
        if (deploymentValue(key) !== undefined) {
            continue
        }
        const value = saved.get(name)
        if (value === undefined) {
            delete process.env[name]
            loaded.delete(name)
        } else {
            process.env[name] = value
            loaded.add(name)
        }
    }
    process.env[infisicalLoadedKeysEnv] = JSON.stringify([...loaded])
    resetSettings()
    const current = getSettings()
    if (
        previous.paddle.apiKey !== current.paddle.apiKey ||
        previous.paddle.clientToken !== current.paddle.clientToken ||
        previous.paddle.webhookSecret !== current.paddle.webhookSecret ||
        previous.paddle.environment !== current.paddle.environment ||
        previous.plans.plus.paddlePriceId !== current.plans.plus.paddlePriceId ||
        previous.plans.max.paddlePriceId !== current.plans.max.paddlePriceId
    ) {
        resetPaddle()
        refreshPlanPrices().catch((error: unknown) => logger.warn("Billing.prices", "Could not refresh the plan prices", error))
    }
}
