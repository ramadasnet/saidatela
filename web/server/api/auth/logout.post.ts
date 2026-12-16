// End the current dashboard session.
import {z} from "zod"
import {hasPushSubscription} from "../../data/push-subscriptions"
import {destroySession, getAuthContext, startAppLockRecovery} from "../../domain/auth/session"
import {pushRecoveryProof} from "../../domain/notifications/push"
import {getSettings, loginFlags} from "../../utils/settings"

const bodySchema = z.object({pushEndpoint: z.string().max(4096).optional(), recovery: z.boolean().optional()}).optional()

export default defineEventHandler(async (event) => {
    const body = await readValidatedBody(event, bodySchema.parse)
    // Leaving an enrolled app lock from its lock screen limits the next sign in on this device to an email link.
    const context = body?.recovery ? await getAuthContext(event).catch(() => null) : null
    let pushRecovery: string | undefined
    if (context?.appLock) {
        if (loginFlags(getSettings()).magicLinkLogin) {
            startAppLockRecovery(event)
        }
        if (body?.pushEndpoint && (await hasPushSubscription(context.user._id, body.pushEndpoint).catch(() => false))) {
            pushRecovery = pushRecoveryProof(context.user._id)
            setHeader(event, "Cache-Control", "no-store")
        }
    }
    await destroySession(event, body?.pushEndpoint)
    return {ok: true, pushRecovery}
})
