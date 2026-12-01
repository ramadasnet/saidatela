// https://nuxt.com/docs/api/configuration/nuxt-config
// Public runtime configuration is derived from the SetMeUp settings so there is a single source of truth.
import {getSettings, isBillingConfigured, loginFlags} from "./server/utils/settings"

const settings = getSettings()
const appHost = new URL(settings.app.url).hostname

// Only expose the plan attributes the browser needs (limits and prices, never Paddle identifiers).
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
    css: ["~/assets/css/main.css"],
    // DevTools instruments the whole app; keep it opt-in so idle `nuxt dev` stays lean.
    devtools: {enabled: process.env.NUXT_DEVTOOLS === "true"},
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
        // useEvent() lets server code read the request language (server/plugins/i18n.ts).
        experimental: {asyncContext: true}
    },
    runtimeConfig: {
        public: {
            appName: settings.app.name,
            siteUrl: settings.app.url,
            supportEmail: settings.app.supportEmail,
            operator: settings.app.operator,
            supportChatUrl: settings.app.ragpulseProjectId ? `${settings.app.ragpulseUrl}/chat/${encodeURIComponent(settings.app.ragpulseProjectId)}` : "",
            downloads: settings.app.downloads,
            mapboxToken: settings.mapbox.token,
            mapboxStyle: settings.mapbox.style,
            // Environment specific UI defaults; overridable per deployment with NUXT_PUBLIC_MAPBOX_DEFAULT_CENTER
            // and NUXT_PUBLIC_TIMEZONE_FALLBACKS without a rebuild (promoting them to SetMeUp keys needs the
            // settings schema in server/utils/settings.ts).
            mapboxDefaultCenter: [13.405, 52.52],
            timezoneFallbacks: ["UTC", "Europe/Berlin", "Europe/Lisbon", "America/New_York"],
            plans: publicPlans,
            billingConfigured: isBillingConfigured(settings),
            promo: settings.promo,
            extraTimePresets: settings.screenTime.extraTimePresets,
            screenTimeDefaults: {dailyLimitMinutes: settings.screenTime.defaultDailyLimitMinutes, window: settings.screenTime.defaultWindow},
            offlineAfterMinutes: settings.devices.offlineAfterMinutes,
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
