// Populate browser runtime config after container settings and Infisical secrets have loaded.
import {getSettings} from "../utils/settings"

export default defineNitroPlugin((nitroApp) => {
    const token = getSettings().mapbox.token
    if (!token || process.env.NUXT_PUBLIC_MAPBOX_TOKEN || process.env.NITRO_PUBLIC_MAPBOX_TOKEN) return
    nitroApp.hooks.hook("request", (event) => {
        useRuntimeConfig(event).public.mapboxToken = token
    })
})
