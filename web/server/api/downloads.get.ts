// Child app download links for the /downloads page. Resolved at request time: nuxt.config bakes runtimeConfig at
// build time, before Infisical loads secrets and SDT_* overrides into the environment.
import {getSettings} from "../utils/settings"

export default defineEventHandler(() => getSettings().app.downloads)
