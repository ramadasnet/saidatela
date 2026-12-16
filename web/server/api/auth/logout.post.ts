// End the current dashboard session.
import {z} from "zod"
import {destroySession, getAuthContext, startAppLockRecovery} from "../../domain/auth/session"
import {getSettings, loginFlags} from "../../utils/settings"

const bodySchema = z.object({pushEndpoint: z.string().max(4096).optional(), recovery: z.boolean().optional()}).optional()

export default defineEventHandler(async (event) => {
    const body = await readValidatedBody(event, bodySchema.parse)
    // Leaving an enrolled app lock from its lock screen limits the next sign in on this device to an email link.
    if (body?.recovery && loginFlags(getSettings()).magicLinkLogin && (await getAuthContext(event).catch(() => null))?.appLock) {
        startAppLockRecovery(event)
    }
    await destroySession(event, body?.pushEndpoint)
    return {ok: true}
})
