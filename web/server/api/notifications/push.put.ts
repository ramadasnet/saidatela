import {savePushSubscription} from "../../data/push-subscriptions"
import {getSessionTokenHash, requireAuth} from "../../domain/auth/session"
import {guardianPushConfig, pushSubscriptionSchema} from "../../domain/notifications/push"
import {localizedError} from "../../utils/i18n"

export default defineEventHandler(async (event) => {
    const {user} = await requireAuth(event)
    if (!guardianPushConfig()) {
        throw createError({statusCode: 503, statusMessage: "Web Push is not configured"})
    }
    const {endpoint, keys} = await readValidatedBody(event, pushSubscriptionSchema.parse)
    const tokenHash = getSessionTokenHash(event)
    if (!tokenHash || !(await savePushSubscription(user._id, tokenHash, endpoint, keys))) {
        throw localizedError(401, "server.errors.authRequired")
    }
    return {ok: true}
})
