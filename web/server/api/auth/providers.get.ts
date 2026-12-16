// Which login methods are configured. Resolved at request time: nuxt.config bakes the flags at
// build time, before secrets (Infisical) reach the environment, so they cannot live in runtimeConfig.
// After leaving the app lock, or while this browser holds a locked session, it is offered the email link only.
import {oauthBlockedByAppLock} from "../../domain/auth/session"
import {getSettings, loginFlags} from "../../utils/settings"

export default defineEventHandler(async (event) => {
    const flags = loginFlags(getSettings())
    setHeader(event, "Cache-Control", "no-store")
    const block = await oauthBlockedByAppLock(event)
    return block ? {...flags, googleLogin: false, microsoftLogin: false, appleLogin: false, appLockRecovery: block === "recovery"} : {...flags, appLockRecovery: false}
})
