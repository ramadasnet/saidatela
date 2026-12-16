// Which login methods are configured. Resolved at request time: nuxt.config bakes the flags at
// build time, before secrets (Infisical) reach the environment, so they cannot live in runtimeConfig.
// After leaving the app lock, this browser is offered the email link only.
import {hasAppLockRecovery} from "../../domain/auth/session"
import {getSettings, loginFlags} from "../../utils/settings"

export default defineEventHandler((event) => {
    const flags = loginFlags(getSettings())
    setHeader(event, "Cache-Control", "no-store")
    return hasAppLockRecovery(event) ? {...flags, googleLogin: false, microsoftLogin: false, appleLogin: false, appLockRecovery: true} : {...flags, appLockRecovery: false}
})
