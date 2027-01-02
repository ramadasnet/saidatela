// Settings editor backed by Infisical. Each editable key maps to the secret the web app loads at startup, named after
// its path (`auth_google_clientId`). Reading and saving go through SetMeUp; secrets are removed in Infisical itself.
// Values are validated before they are written. Saved values take effect after restart.
import {createError, readValidatedBody, type H3Event} from "h3"
import setmeup from "setmeup"
import {z} from "zod"
import {hashSecret} from "../../../web/server/utils/codes"
import logger from "../../../web/server/utils/logger"
import {settingsSchema} from "../../../web/server/utils/settings"
import {timelineRetentionOptions} from "~~/shared/types/domain"
import {infisicalConfigured, infisicalEnabled, infisicalOptions, loadSettingsFiles} from "../../../web/server/utils/settings-files"
import type {SettingField, SettingGroup, SettingsResponse, SettingsUpdateResponse, SettingType} from "../../shared/contracts"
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
    {key: `plans.${plan}.priceEur`, label: "Yearly price (EUR)", type: "number", hint: plan === "free" ? undefined : "Fallback only: the live Stripe price wins once loaded"},
    {key: `plans.${plan}.parents`, label: "Guardians", type: "number"},
    {key: `plans.${plan}.children`, label: "Children", type: "number"},
    {key: `plans.${plan}.devicesPerChild`, label: "Devices per child", type: "number"},
    {key: `plans.${plan}.customSchedules`, label: "Custom schedules", type: "boolean"},
    {key: `plans.${plan}.locationSchedules`, label: "Location schedules", type: "boolean"},
    {key: `plans.${plan}.autoLocation`, label: "Automatic location", type: "boolean"},
    {key: `plans.${plan}.aiAdvice`, label: "AI advice", type: "boolean"},
    {key: `plans.${plan}.mcp`, label: "MCP access", type: "boolean"},
    {key: `plans.${plan}.timelineRetentionDays`, label: "Timeline retention (days)", type: "select", options: timelineRetentionOptions.map(String)},
    ...(plan === "free"
        ? []
        : [
              {key: `plans.${plan}.stripe.productId`, label: "Stripe product ID", hint: "prod_..."},
              {key: `plans.${plan}.stripe.priceId`, label: "Stripe yearly price ID", hint: "price_..."}
          ])
]

// Curated, important keys only. Bootstrap values (database credentials, the session secret, the admin allow list) stay
// with the deployment: editing them here could lock everyone out or sign every parent out.
const groups: GroupDefinition[] = [
    {
        id: "billing",
        label: "Billing",
        description: "Stripe Managed Payments (merchant of record) credentials. The secret key decides between test and live mode.",
        fields: [
            {key: "stripe.secretKey", label: "Secret key", secret: true, hint: "sk_live_... or sk_test_..."},
            {key: "stripe.webhookSecret", label: "Webhook signing secret", secret: true, hint: "whsec_..."}
        ]
    },
    {id: "plan-free", label: "Free plan", description: "Limits of the Free plan.", fields: planFields("free")},
    {id: "plan-plus", label: "Plus plan", description: "Limits, fallback price and Stripe product of the Plus plan.", fields: planFields("plus")},
    {id: "plan-max", label: "Max plan", description: "Limits, fallback price and Stripe product of the Max plan.", fields: planFields("max")},
    {
        id: "promo",
        label: "Promotion",
        description: "Plan given for free to families that sign up while Stripe billing is not configured.",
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
            {key: "auth.session.days", label: "Session lifetime (days)", type: "number"},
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
            {key: "mail.from", label: "From address", hint: "For messages that can receive replies, in Name <address@domain> format"},
            {key: "mail.noreplyFrom", label: "No-reply from address", hint: "For automated messages. Leave blank to use the default From address"}
        ]
    },
    {
        id: "ai",
        label: "AI advisor",
        description: "OpenAI-compatible provider of the child recommendations.",
        fields: [
            {key: "ai.provider.baseUrl", label: "Base URL", type: "url"},
            {key: "ai.provider.apiKey", label: "API key", secret: true},
            {key: "ai.provider.model", label: "Model"},
            {key: "ai.advice.lookbackDays", label: "Lookback (days)", type: "number"},
            {key: "ai.advice.weekday", label: "Advice weekday", type: "select", options: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]},
            {key: "ai.advice.time", label: "Advice time", hint: "HH:MM up to 23:00, in the family timezone"},
            {key: "ai.advice.inactiveWeeks", label: "Turn off after inactivity (weeks)", type: "number"},
            {key: "ai.provider.timeoutMs", label: "Timeout (ms)", type: "number"}
        ]
    },
    {
        id: "integrations",
        label: "Push and maps",
        description: "Firebase Cloud Messaging for push hints, Mapbox and Google for maps and reverse geocoding.",
        fields: [
            {key: "firebase.projectId", label: "Firebase project ID"},
            {key: "firebase.serviceAccount", label: "Firebase service account", secret: true, type: "text", hint: "Service account JSON"},
            {key: "mapbox.token", label: "Mapbox browser token", secret: true, hint: "Public token for browser maps; restrict it to your website URLs"},
            {key: "mapbox.serverToken", label: "Mapbox reverse geocoding token", secret: true, hint: "Server-side public-scope token without URL restrictions; falls back to the browser token if unset"},
            {key: "mapbox.style", label: "Mapbox style"},
            {key: "google.geocoding.apiKey", label: "Google Geocoding API key", secret: true}
        ]
    },
    {
        id: "app",
        label: "Application",
        description: "Support contacts and child app downloads.",
        fields: [
            {key: "app.support.email", label: "Support email", type: "email"},
            {key: "app.support.ragpulse.url", label: "RAGPulse chat URL", type: "url"},
            {key: "app.support.ragpulse.projectId", label: "RAGPulse project ID", hint: "Empty shows the support email instead of the chat"},
            {key: "app.downloads.android", label: "Android download", type: "url", hint: "Google Play link or APK file"},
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
            {key: "devices.heartbeat.activeSeconds", label: "Heartbeat (seconds)", type: "number"},
            {key: "devices.heartbeat.idleMinutes", label: "Idle heartbeat (minutes)", type: "number"},
            {key: "devices.heartbeat.offlineAfterMinutes", label: "Offline after (minutes)", type: "number"},
            {key: "devices.batteryLowPercent", label: "Low battery event (%)", type: "number"},
            {key: "devices.timeline.wifiDisconnectAfterSeconds", label: "Wi-Fi disconnect event delay (seconds)", type: "number"},
            {key: "devices.timeline.appUsedAfterSeconds", label: "App usage event delay (seconds)", type: "number"},
            {key: "devices.pairing.codeMinutes", label: "Pairing code lifetime (minutes)", type: "number"},
            {key: "devices.retention.eventsDays", label: "Timeline retention (days)", type: "number"},
            {key: "devices.retention.usageDays", label: "Usage retention (days)", type: "number"},
            {key: "screenTime.defaults.dailyLimitMinutes", label: "Default daily limit (minutes)", type: "number"},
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
            {key: "admin.session.hours", label: "Admin session (hours)", type: "number"},
            {key: "admin.supportAccess.days", label: "Support access consent (days)", type: "number", hint: "How long a parent's consent lasts"}
        ]
    }
]

const fields = new Map(groups.flatMap((group) => group.fields).map((field) => [field.key, field]))
const secretName = (key: string) => key.replaceAll(".", "_")
// A deployment environment variable, which the web app keeps over Infisical.
const deploymentValue = (key: string) => process.env[`SDT_${secretName(key)}`]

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

type Tree = Record<string, unknown>

// Map SetMeUp/Infisical failures to a concise 502 without forwarding raw upstream response bodies.
function infisicalError(error: unknown) {
    const raw = error instanceof Error ? error.message : ""
    const http = raw.match(/^(Infisical (?:login|[A-Z]+ \S+) failed):\s*(\d{3})\b/)
    const statusMessage = http ? `${http[1]} (${http[2]})` : raw.startsWith("Existing Infisical secrets") ? raw : "Infisical could not be reached"
    return createError({statusCode: 502, statusMessage})
}

// Secrets currently stored in Infisical, as a settings tree.
async function readStored(): Promise<Tree> {
    try {
        return ((await setmeup.newInstance().loadFromInfisical(infisicalOptions())) ?? {}) as Tree
    } catch (error) {
        throw infisicalError(error)
    }
}

/**
 * Settings tree the web app would load: files, then the given Infisical values, then the deployment environment.
 * A separate SetMeUp instance keeps the cached application settings untouched.
 */
function composeSettings(stored: Tree): Tree {
    const instance = setmeup.newInstance()
    loadSettingsFiles(instance)
    instance.loadJson(structuredClone(stored))
    instance.loadFromEnv("SDT")
    return structuredClone(instance.settings) as Tree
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
function revisionOf(stored: Tree): string | null {
    const entries = [...fields.keys()].map((key) => [key, getPath(stored, key)]).filter(([, value]) => value !== undefined)
    return entries.length ? hashSecret(`admin-settings:${JSON.stringify(entries)}`) : null
}

function view(stored: Tree | null): SettingsResponse {
    const connection = infisicalOptions()
    const values = stored ?? {}
    const tree = composeSettings(values)
    const errors = validate(tree)
    return {
        available: stored !== null,
        environment: stored ? connection.environment : "",
        secretPath: stored ? connection.secretPath : "",
        revision: revisionOf(values),
        groups: groups.map((group): SettingGroup => ({
            id: group.id,
            label: group.label,
            description: group.description,
            fields: group.fields.map((definition): SettingField => {
                const env = secretName(definition.key)
                const text = asText(getPath(tree, definition.key))
                const source = deploymentValue(definition.key) !== undefined ? "environment" : getPath(values, definition.key) !== undefined ? "infisical" : "default"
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
    if (!infisicalEnabled()) {
        return view(null)
    }
    // A partial SDT_infisical_* configuration already fails startup in web/server/utils/settings.ts.
    return view(await readStored())
}

const updateSchema = z.object({
    revision: z.string().max(200).nullable(),
    changes: z.record(z.string(), z.string().max(16_384)).refine((changes) => Object.keys(changes).length > 0, "Nothing to change")
})

let pending: Promise<unknown> = Promise.resolve()

/**
 * Validate and save changes to Infisical without changing the running settings.
 * Updates run one at a time and fail with 409 when the stored values changed since the editor loaded them.
 */
export async function updateSettings(event: H3Event): Promise<SettingsUpdateResponse> {
    if (!infisicalConfigured()) {
        throw createError({statusCode: 503, statusMessage: "Infisical is not configured for the admin"})
    }
    const update = await readValidatedBody(event, updateSchema.parse)
    const unknown = Object.keys(update.changes).filter((key) => !fields.has(key))
    if (unknown.length) {
        throw createError({statusCode: 400, statusMessage: `Unknown settings: ${unknown.join(", ")}`})
    }
    const run = pending.then(async () => {
        const stored = await readStored()
        if (revisionOf(stored) !== update.revision) {
            throw createError({statusCode: 409, statusMessage: "Settings changed since you opened the editor. Reload and try again."})
        }
        const next = structuredClone(stored)
        const changes: Tree = {}
        const invalid: Record<string, string> = {}
        for (const [key, value] of Object.entries(update.changes)) {
            if (fields.get(key)?.type !== "text" && value.trim() !== value) {
                invalid[key] = "Remove the leading or trailing spaces"
            } else {
                // Infisical trims values (and SetMeUp refuses untrimmed ones), e.g. a pasted key with a final newline.
                setPath(next, key, value.trim())
                setPath(changes, key, value.trim())
            }
        }
        const errors = {...validate(composeSettings(next)), ...invalid}
        const failed = Object.fromEntries(Object.entries(errors).filter(([key]) => key in update.changes))
        if (Object.keys(failed).length) {
            throw createError({statusCode: 400, statusMessage: `Invalid setting: ${Object.keys(failed).join(", ")}`, data: {fields: failed}})
        }
        // Names only: the audit log never stores setting values.
        await audited(event, "settings.update", infisicalOptions().environment, {set: Object.keys(update.changes).map(secretName)}, async () => {
            try {
                await setmeup.newInstance().saveToInfisical(changes, infisicalOptions())
            } catch (error) {
                throw infisicalError(error)
            }
        })
        return {...view(await readStored()), restartRequired: true as const}
    })
    pending = run.catch(() => undefined)
    return run
}
