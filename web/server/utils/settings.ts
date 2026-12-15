// Load, validate and cache application settings with SetMeUp.
// Files are loaded from the settings directory (settings.json, settings.NODE_ENV.json, settings.secret.json),
// then Infisical secrets (named without prefix, e.g. auth_google_clientId), then SDT_ prefixed environment variables.
import setmeup from "setmeup"
import {z} from "zod"
import {timelineRetentionOptions} from "../../shared/types/domain"
import {infisicalConfigured, infisicalEnabled, infisicalOptions, loadSettingsFiles} from "./settings-files"

// Fetched once on import, so getSettings() can stay synchronous. Tests never contact Infisical.
// A partial SDT_INFISICAL_* configuration fails startup instead of letting SetMeUp fill gaps from SMU_INFISICAL_*.
if (process.env.NODE_ENV !== "test" && infisicalEnabled() && !infisicalConfigured()) {
    throw new Error("SDT_INFISICAL_CLIENT_SECRET and SDT_INFISICAL_PROJECT_ID are required when SDT_INFISICAL_CLIENT_ID is set")
}
const vault = process.env.NODE_ENV === "test" || !infisicalEnabled() ? null : await setmeup.newInstance().loadFromInfisical(infisicalOptions())

// Environment variables always arrive as strings, so every leaf accepts coercion.
const bool = z.preprocess((value) => (value === "true" ? true : value === "false" ? false : value), z.boolean())
const int = z.coerce.number().int()
const str = z.preprocess((value) => (value === undefined || value === null ? "" : String(value)), z.string())
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM")
const intList = z.preprocess(
    (value) =>
        typeof value === "number"
            ? [value]
            : typeof value === "string"
              ? value
                    .split(",")
                    .map((item) => Number(item.trim()))
                    .filter((item) => Number.isFinite(item))
              : value,
    z.array(z.number().int().positive())
)

const planSchema = z.object({
    name: str,
    parents: int.min(1),
    children: int.min(1),
    devicesPerChild: int.min(1),
    customSchedules: bool,
    locationSchedules: bool,
    autoLocation: bool,
    aiAdvice: bool,
    mcp: bool,
    // Must be one of the windows parents can pick, so reads and purgeExpired cap at the same day count.
    timelineRetentionDays: int.refine((value) => (timelineRetentionOptions as readonly number[]).includes(value), `Expected one of ${timelineRetentionOptions.join(", ")}`),
    priceEur: z.coerce.number().min(0),
    stripe: z.object({productId: str, priceId: str})
})

// One rate limit bucket: at most `maxAttempts` requests per key within `windowSeconds`.
const rateLimitBucketSchema = z.object({
    maxAttempts: int.min(1),
    windowSeconds: int.min(1)
})

// Comma-separated list (environment variables) or array of lowercased email addresses.
const emailList = z.preprocess(
    (value) =>
        typeof value === "string"
            ? value
                  .split(",")
                  .map((item) => item.trim())
                  .filter(Boolean)
            : value,
    z.array(z.email().transform((item) => item.toLowerCase()))
)

// Full settings tree. Keep in sync with settings.json.
export const settingsSchema = z.object({
    // Admin site (admin/): staff Google sign-in, the allow-listed admins, and how long a parent's support access consent lasts.
    admin: z.object({
        // Admin site origin. Empty derives it from app.url ("dev.example.com" becomes "dev-admin.example.com", localhost uses port 3011).
        url: str.pipe(z.union([z.literal(""), z.url().transform((value) => new URL(value).origin)])),
        allowedEmails: emailList,
        // Google OAuth client of the admin site. Empty falls back to auth.google (add the admin callback URL to that client).
        google: z.object({clientId: str, clientSecret: str}),
        session: z.object({hours: int.min(1).max(24)}),
        supportAccess: z.object({days: int.min(1).max(365)})
    }),
    // AI advisor for child device recommendations (any OpenAI-compatible chat completions provider).
    // An empty model defaults to OpenRouter's free models router on OpenRouter; other providers need an explicit model.
    ai: z
        .object({
            provider: z.object({baseUrl: str.pipe(z.url()), apiKey: str, model: str, timeoutMs: int.min(1000).max(120000)}),
            openrouter: z.object({defaultModel: str}),
            advice: z.object({
                lookbackDays: int.min(1).max(365),
                weekday: z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
                time: clock,
                inactiveWeeks: int.min(1)
            })
        })
        .transform((ai) => {
            const {provider} = ai
            const model = provider.model.trim() || (new URL(provider.baseUrl).hostname === "openrouter.ai" ? ai.openrouter.defaultModel : "")
            return {...ai, provider: {...provider, model}}
        }),
    app: z.object({
        name: str,
        url: z.url().transform((value) => new URL(value).origin),
        // Umami pageviews on public pages plus dashboard sections, no IDs, names or titles (app/plugins/umami.client.ts), read at runtime; an empty websiteId disables it.
        analytics: z.object({umami: z.object({scriptUrl: str.pipe(z.url()), websiteId: str})}),
        // Shown on the legal pages.
        operator: z.object({businessId: str, city: str, legalForm: str, name: str, street: str}),
        support: z.object({email: str, ragpulse: z.object({url: z.url().transform((value) => new URL(value).origin), projectId: str})}),
        timezoneFallbacks: z.preprocess((value) => (typeof value === "string" ? value.split(",").map((zone) => zone.trim()) : value), z.array(z.string().min(1))),
        downloads: z.object({
            android: str,
            ios: str,
            macos: str,
            windows: str
        })
    }),
    logging: z.object({
        json: bool,
        timestamp: bool,
        level: z.enum(["debug", "info", "warn", "error"])
    }),
    database: z.object({
        // SQLite file used outside production when remote D1 credentials are absent. Relative paths resolve from the settings directory.
        sqlite: z.object({path: str}),
        d1: z.object({accountId: str, databaseId: str, apiToken: str}),
        // How often expired rows are deleted. Reads already ignore them; this only bounds storage.
        purgeIntervalMinutes: int.min(1)
    }),
    devtools: z.object({enabled: bool}),
    auth: z.object({
        session: z.object({cookie: str.pipe(z.string().min(1)), days: int.min(1)}),
        magicLinkMinutes: int.min(1),
        inviteDays: int.min(1),
        // MCP OAuth 2.1 authorization server lifetimes (see server/domain/mcp/oauth.ts).
        mcp: z.object({
            accessTokenMinutes: int.min(1),
            refreshTokenDays: int.min(1),
            authorizationMinutes: int.min(1),
            codeSeconds: int.min(1),
            clientMetadataHours: int.min(1)
        }),
        google: z.object({clientId: str, clientSecret: str}),
        // Personal Microsoft accounts only: the app registration must allow personal accounts.
        microsoft: z.object({clientId: str, clientSecret: str}),
        // Sign in with Apple: Services ID, team id, key id and the .p8 key (contents or file path).
        apple: z.object({clientId: str, teamId: str, keyId: str, privateKey: str})
    }),
    security: z.object({
        sessionSecret: str,
        checkOrigin: bool
    }),
    // Throttling of abuse-prone endpoints (see docs/device-api.md). Keep in sync with settings.json.
    rateLimit: z.object({
        enabled: bool,
        // Trust X-Forwarded-For for the client IP only behind a proxy that sanitizes it; otherwise the
        // direct connection address is used so callers cannot rotate IPs by spoofing the header.
        trustProxy: bool,
        devicePair: rateLimitBucketSchema,
        magicLink: rateLimitBucketSchema,
        codeIssue: rateLimitBucketSchema,
        timeRequest: rateLimitBucketSchema,
        oauthClient: rateLimitBucketSchema
    }),
    // App store review access (see review.* in settings.json).
    review: z.object({
        familyId: str,
        pairingCode: str,
        emailDomains: z.preprocess(
            (value) => (typeof value === "string" ? value.split(",") : value),
            z.array(z.string().trim().toLowerCase()).transform((list) => list.filter(Boolean))
        )
    }),
    mail: z.object({
        host: str,
        port: int.min(1).max(65535),
        secure: bool,
        user: str,
        password: str,
        from: str,
        noreplyFrom: str
    }),
    // web-push only accepts a mailto: or https: subject. Empty falls back to `mailto:<app.support.email>`.
    webPush: z.object({publicKey: str, privateKey: str, subject: str.pipe(z.union([z.literal(""), z.string().regex(/^(?:mailto:\S+|https:\/\/\S+)$/, "Expected a mailto: or https:// URI")]))}),
    devices: z.object({
        pairing: z.object({codeLength: int.min(6).max(16), codeMinutes: int.min(1)}),
        // Guardian codes (TOTP) that devices verify offline: see docs/device-api.md.
        guardianCode: z.object({digits: int.min(6).max(10), periodSeconds: int.min(30), toleranceSteps: int.min(0).max(10)}),
        heartbeat: z.object({activeSeconds: int.min(10), idleMinutes: int.min(1), offlineAfterMinutes: int.min(1)}),
        // A heartbeat whose battery level drops to or below this percentage records a `battery_low` event.
        batteryLowPercent: int.min(1).max(99),
        timeline: z.object({wifiDisconnectAfterSeconds: int.min(0).max(86_400), appUsedAfterSeconds: int.min(0).max(86_400)}),
        retention: z.object({eventsDays: int.min(1), usageDays: int.min(1)})
    }),
    screenTime: z.object({
        extraTimePresets: intList,
        reactivatePresets: intList,
        defaults: z.object({dailyLimitMinutes: int.min(0), window: z.object({start: clock, end: clock})}),
        timeRequestExpiryMinutes: int.min(5)
    }),
    plans: z.object({
        free: planSchema,
        plus: planSchema,
        max: planSchema
    }),
    // Free paid plan for every family until `endsAt` (ISO instant with offset). Empty disables it.
    promo: z.object({
        plan: z.enum(["plus", "max"]),
        endsAt: str.pipe(z.union([z.literal(""), z.iso.datetime({offset: true})]))
    }),
    // Scheduled jobs triggered by the Cloudflare cron Worker (web/cron) through POST /api/jobs.
    jobs: z.object({
        secret: str,
        schedules: z.record(z.string(), str)
    }),
    // Stripe with Managed Payments (merchant of record): secret API key (test or live) and webhook signing secret.
    stripe: z.object({
        secretKey: str,
        webhookSecret: str
    }),
    firebase: z.object({
        projectId: str,
        serviceAccount: str
    }),
    google: z.object({geocoding: z.object({apiKey: str})}),
    mapbox: z.object({
        defaultCenter: z.preprocess((value) => (typeof value === "string" ? value.split(",") : value), z.tuple([z.coerce.number().min(-180).max(180), z.coerce.number().min(-90).max(90)])),
        token: str,
        serverToken: str,
        style: str
    })
})

export type Settings = z.infer<typeof settingsSchema>
export type PlanSettings = Settings["plans"][keyof Settings["plans"]]

// Validate a raw settings object (exported for tests).
export function parseSettings(raw: unknown): Settings {
    return settingsSchema.parse(raw)
}

let cached: Settings | undefined

// Load settings once: JSON files first, then environment overrides, then validation.
export function getSettings(): Settings {
    if (cached) {
        return cached
    }
    loadSettingsFiles(setmeup)
    if (vault) {
        setmeup.loadJson(vault)
    }
    setmeup.loadFromEnv("SDT")
    const settings = parseSettings(setmeup.settings)
    const cloudflareToken = cloudflareApiToken()
    if (cloudflareToken) {
        const {database, mail} = settings
        if (!mail.password.trim() && mail.host === "smtp.mx.cloudflare.net" && mail.port === 465 && mail.secure && mail.user === "api_token") {
            mail.password = cloudflareToken
        }
        const {d1} = database
        if (!d1.apiToken.trim() && d1.accountId.trim() && d1.databaseId.trim()) {
            d1.apiToken = cloudflareToken
        }
    }
    return (cached = settings)
}

// Cloudflare token from the environment, or the CLOUDFLARE_API_TOKEN secret in Infisical.
export function cloudflareApiToken(): string | undefined {
    const stored = (vault as {CLOUDFLARE?: {API?: {TOKEN?: unknown}}} | null)?.CLOUDFLARE?.API?.TOKEN
    return process.env.CLOUDFLARE_API_TOKEN?.trim() || (stored ? String(stored).trim() : undefined)
}

// Drop the cached settings so the next call reloads them (tests only).
export function resetSettings(): void {
    cached = undefined
    setmeup.reset()
}

// Error raised when a required setting is missing; Nitro maps `statusCode` to the HTTP response.
export class MissingSettingError extends Error {
    statusCode = 503
    statusMessage: string

    constructor(name: string) {
        super(`Missing required setting: ${name}`)
        this.statusMessage = this.message
    }
}

// Return a setting that must be present, failing with a service-unavailable error otherwise.
export function requireSetting<T>(value: T, name: string): NonNullable<T> {
    if (value === undefined || value === null || value === "") {
        throw new MissingSettingError(name)
    }
    return value as NonNullable<T>
}

// Whether the Stripe credentials (secret key and webhook secret, without which a paid subscription
// would never activate) and at least one paid plan are configured.
export function isBillingConfigured(settings: Settings = getSettings()): boolean {
    const {plus, max} = settings.plans
    const {secretKey, webhookSecret} = settings.stripe
    return Boolean(secretKey && webhookSecret && [plus, max].some((plan) => plan.stripe.productId && plan.stripe.priceId))
}

// Public login flags shown on the login page. nuxt.config bakes them at build time as defaults;
// GET /api/auth/providers recomputes them per request, after secrets reached the environment.
export function loginFlags(settings: Settings) {
    return {
        googleLogin: Boolean(settings.auth.google.clientId),
        microsoftLogin: Boolean(settings.auth.microsoft.clientId),
        appleLogin: Boolean(settings.auth.apple.clientId),
        magicLinkLogin: Boolean(settings.mail.host && (settings.mail.password || !settings.mail.user))
    }
}
