// Admin site: a standalone Nuxt app that reuses the web app's server code (settings, D1 access, billing) from ../web.
import {fileURLToPath} from "node:url"

const web = fileURLToPath(new URL("../web", import.meta.url))
const webShared = fileURLToPath(new URL("../web/shared", import.meta.url))

// The web settings files are the single source of truth; the start script and the Docker image set it at runtime.
process.env.SDT_SETTINGS_DIR ||= web

const {adminUrl} = await import("./server/utils/config")
const configuredAdminUrl = adminUrl()

export default defineNuxtConfig({
    compatibilityDate: "2025-07-15",
    devtools: {enabled: false},
    css: ["~/assets/admin.css"],
    sourcemap: {server: false},
    // Web server code imports "~~/shared/..." (its own root); point it at the web app from here too.
    alias: {"~~/shared": webShared},
    vite: {
        server: {allowedHosts: configuredAdminUrl ? [new URL(configuredAdminUrl).hostname] : []}
    },
    nitro: {
        preset: "bun",
        sourceMap: false,
        // Bun runs ES2022: server/utils/settings.ts awaits SetMeUp's loadFromInfisical at the top level.
        esbuild: {options: {target: "es2022"}},
        alias: {"~~/shared": webShared}
    },
    app: {
        head: {
            title: "Saidatela Admin",
            htmlAttrs: {lang: "en"},
            meta: [
                {name: "robots", content: "noindex, nofollow"},
                {name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover"}
            ],
            link: [{rel: "icon", type: "image/svg+xml", href: "/favicon.svg"}]
        }
    },
    typescript: {strict: true, typeCheck: false}
})
