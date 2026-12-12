import {savePushSubscription} from "../../data/push-subscriptions"
import {requireAuth} from "../../domain/auth/session"
import {guardianPushConfig, pushSubscriptionSchema} from "../../domain/notifications/push"

export default defineEventHandler(async (event) => {
    const {user} = await requireAuth(event)
    if (!guardianPushConfig()) {
        throw createError({statusCode: 503, statusMessage: "Web Push is not configured"})
    }
    const {endpoint, keys} = await readValidatedBody(event, pushSubscriptionSchema.parse)
    await savePushSubscription(user._id, endpoint, keys)
    return {ok: true}
})
