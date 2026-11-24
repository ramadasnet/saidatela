// Update the signed-in parent's account preferences.
import {z} from "zod"
import {locales} from "~~/shared/i18n"
import {measurementSystems} from "~~/shared/measurement"
import {serializeAccount, setPreferences} from "../../domain/account/preferences"
import {requireAuth} from "../../domain/auth/session"
import {listMcpConnections} from "../../domain/mcp/auth"

const bodySchema = z.object({locale: z.enum(locales).optional(), measurementSystem: z.enum(measurementSystems).optional()})

export default defineEventHandler(async (event) => {
    const auth = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    // Load connections first so a failed lookup can't report an error after the save went through.
    const connections = await listMcpConnections(auth.user._id)
    const user = body.locale || body.measurementSystem ? await setPreferences(auth.user, body) : auth.user
    return serializeAccount(user, auth.family, connections)
})
