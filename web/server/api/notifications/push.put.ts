import {savePushSubscription} from "../../data/push-subscriptions"
import {getSessionTokenHash, requireAuth} from "../../domain/auth/session"
import {guardianPushConfig, matchesPushRecovery, pushRecoverySchema, pushSubscriptionSchema} from "../../domain/notifications/push"
import {localizedError} from "../../utils/i18n"

const bodySchema = pushSubscriptionSchema.extend({recovery: pushRecoverySchema.optional()})

export default defineEventHandler(async (event) => {
    const {user} = await requireAuth(event)
    const {endpoint, keys, recovery} = await readValidatedBody(event, bodySchema.parse)
    if (recovery && !matchesPushRecovery(user._id, recovery)) {
        throw localizedError(403, "server.errors.authRequired")
    }
    await guardianPushConfig()
    const tokenHash = getSessionTokenHash(event)
    const result = tokenHash ? await savePushSubscription(user._id, tokenHash, endpoint, keys) : "unauthorized"
    if (result === "conflict") {
        // The browser must replace its subscription; another account's endpoint is never taken over.
        throw createError({statusCode: 409, statusMessage: "Push subscription belongs to another account"})
    }
    if (result === "unauthorized") {
        throw localizedError(401, "server.errors.authRequired")
    }
    return {ok: true}
})
