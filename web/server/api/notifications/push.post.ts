import {z} from "zod"
import {hasPushSubscription} from "../../data/push-subscriptions"
import {requireAuth} from "../../domain/auth/session"
import {guardianPushConfig, pushEndpointSchema} from "../../domain/notifications/push"

const bodySchema = z.object({endpoint: pushEndpointSchema.optional()})

export default defineEventHandler(async (event) => {
    const {user} = await requireAuth(event)
    const {endpoint} = await readValidatedBody(event, bodySchema.parse)
    const config = guardianPushConfig()
    setHeader(event, "Cache-Control", "no-store")
    return {publicKey: config?.publicKey ?? null, subscribed: Boolean(config && endpoint && (await hasPushSubscription(user._id, endpoint)))}
})
