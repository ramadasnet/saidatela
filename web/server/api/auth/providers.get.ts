// Which login methods are configured. Resolved at request time: nuxt.config bakes the flags at
// build time, before secrets (Infisical) reach the environment, so they cannot live in runtimeConfig.
import {getSettings, loginFlags} from "../../utils/settings"

export default defineEventHandler(() => loginFlags(getSettings()))
