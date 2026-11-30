// Update the signed-in parent's account preferences.
import {z} from "zod"
import {locales} from "~~/shared/i18n"
import {measurementSystems} from "~~/shared/measurement"
import {serializeAccount, setPreferences, setSupportAccess} from "../../domain/account/preferences"
import {requireAuth} from "../../domain/auth/session"
import {listMcpConnections} from "../../domain/mcp/auth"
import logger from "../../utils/logger"

const bodySchema = z.object({
    locale: z.enum(locales).optional(),
    measurementSystem: z.enum(measurementSystems).optional(),
    supportAccess: z.object({familyId: z.string(), days: z.number().int().positive().nullable()}).optional()
})

export default defineEventHandler(async (event) => {
    const auth = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    // Load connections first so a failed lookup can't report an error after the save went through.
    const connections = await listMcpConnections(auth.user._id)
    const {supportAccess, ...preferences} = body
    const user = Object.keys(preferences).length ? await setPreferences(auth.user, preferences) : auth.user
    if (supportAccess !== undefined) {
        await setSupportAccess(user, supportAccess.familyId, supportAccess.days)
        logger.info("Account.supportAccess", `User ${auth.user._id}`, supportAccess.days === null ? "Revoked support access" : "Granted support access")
    }
    return serializeAccount(user, auth.family, connections)
})
