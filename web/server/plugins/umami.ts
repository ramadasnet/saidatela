// Populate the Umami browser config after container settings and Infisical secrets have loaded,
// so self-hosted and staging containers can change or disable analytics without a rebuild.
import {getSettings} from "../utils/settings"

export default defineNitroPlugin((nitroApp) => {
    const {scriptUrl, websiteId} = getSettings().app.analytics.umami
    nitroApp.hooks.hook("request", (event) => {
        useRuntimeConfig(event).public.umami = websiteId ? {scriptUrl, websiteId} : {scriptUrl: "", websiteId: ""}
    })
})
