import {z} from "zod"
import {hasPushSubscription} from "../../data/push-subscriptions"
import {requireAuth} from "../../domain/auth/session"
import {guardianPushConfig, matchesPushRecovery, pushEndpointSchema, pushRecoverySchema} from "../../domain/notifications/push"

const bodySchema = z.object({endpoint: pushEndpointSchema.optional(), recovery: pushRecoverySchema.optional()})

export default defineEventHandler(async (event) => {
    const {user} = await requireAuth(event)
    const {endpoint, recovery} = await readValidatedBody(event, bodySchema.parse)
    const config = await guardianPushConfig()
    setHeader(event, "Cache-Control", "no-store")
    return {publicKey: config.publicKey, subscribed: Boolean(endpoint && (await hasPushSubscription(user._id, endpoint))), canRestore: Boolean(recovery && matchesPushRecovery(user._id, recovery))}
})
