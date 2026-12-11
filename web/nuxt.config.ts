// https://nuxt.com/docs/api/configuration/nuxt-config
// Public runtime configuration is derived from the SetMeUp settings so there is a single source of truth.
import {getSettings, isBillingConfigured, loginFlags} from "./server/utils/settings"

const settings = getSettings()
const appHost = new URL(settings.app.url).hostname
const [longitude, latitude] = settings.mapbox.defaultCenter
const umami = settings.app.analytics.umami

// Only expose the plan attributes the browser needs (limits and prices, never Stripe identifiers).
const publicPlans = Object.fromEntries(
    Object.entries(settings.plans).map(([id, plan]) => [
        id,
        {
            name: plan.name,
            parents: plan.parents,
            children: plan.children,
            devicesPerChild: plan.devicesPerChild,
            customSchedules: plan.customSchedules,
            locationSchedules: plan.locationSchedules,
            autoLocation: plan.autoLocation,
            aiAdvice: plan.aiAdvice,
            mcp: plan.mcp,
            priceEur: plan.priceEur
        }
    ])
)

export default defineNuxtConfig({
    compatibilityDate: "2025-07-15",
    // Umami analytics on every page (error pages included); development leaves the website ID empty.
    app: {
        head: {
            script: umami.websiteId ? [{src: umami.scriptUrl, defer: true, "data-website-id": umami.websiteId}] : []
        }
    },
    css: ["~/assets/css/main.css"],
    // DevTools instruments the whole app; keep it opt-in so idle `nuxt dev` stays lean.
    devtools: {enabled: settings.devtools.enabled},
    appConfig: {
        mapboxDefaultCenter: {longitude, latitude},
        timezoneFallbacks: settings.app.timezoneFallbacks
    },
    modules: ["@pinia/nuxt"],
    sourcemap: {
        server: false
    },
    vite: {
        server: {
            allowedHosts: [appHost],
            headers: {
                "Cache-Control": "no-store, max-age=0"
            }
        }
    },
    nitro: {
        preset: "bun",
        sourceMap: false,
        // Bun runs ES2022: server/utils/settings.ts awaits SetMeUp's loadFromInfisical at the top level.
        esbuild: {options: {target: "es2022"}},
        // useEvent() lets server code read the request language (server/plugins/i18n.ts).
        experimental: {asyncContext: true}
    },
    routeRules: {"/support": {redirect: {to: "/help", statusCode: 301}}},
    runtimeConfig: {
        public: {
            appName: settings.app.name,
            siteUrl: settings.app.url,
            supportEmail: settings.app.support.email,
            operator: settings.app.operator,
            supportChatUrl: settings.app.support.ragpulse.projectId ? `${settings.app.support.ragpulse.url}/chat/${encodeURIComponent(settings.app.support.ragpulse.projectId)}` : "",
            downloads: settings.app.downloads,
            mapboxToken: settings.mapbox.token,
            mapboxStyle: settings.mapbox.style,
            plans: publicPlans,
            billingConfigured: isBillingConfigured(settings),
            promo: settings.promo,
            extraTimePresets: settings.screenTime.extraTimePresets,
            screenTimeDefaults: {dailyLimitMinutes: settings.screenTime.defaults.dailyLimitMinutes, window: settings.screenTime.defaults.window},
            offlineAfterMinutes: settings.devices.heartbeat.offlineAfterMinutes,
            // Defaults only: the login page asks /api/auth/providers instead, because secrets
            // loaded into the environment at runtime (Infisical) are invisible to this build
            // time evaluation.
            ...loginFlags(settings)
        }
    },
    typescript: {
        strict: true,
        // Skip the persistent vue-tsc watcher during `nuxt dev` / `nuxt build`.
        // Typecheck with `bun run typecheck` or `bun run check` instead.
        typeCheck: false
    }
})
