import {z} from "zod"
import {removePushSubscription} from "../../data/push-subscriptions"
import {requireAuth} from "../../domain/auth/session"
import {pushEndpointSchema} from "../../domain/notifications/push"

const bodySchema = z.object({endpoint: pushEndpointSchema})

export default defineEventHandler(async (event) => {
    const {user} = await requireAuth(event)
    const {endpoint} = await readValidatedBody(event, bodySchema.parse)
    await removePushSubscription(user._id, endpoint)
    return {ok: true}
})
