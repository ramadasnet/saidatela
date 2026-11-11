// Update the signed-in parent's account preferences.
import {z} from "zod"
import {locales} from "~~/shared/i18n"
import {serializeAccount, setLocale} from "../../domain/account/preferences"
import {requireAuth} from "../../domain/auth/session"
import {listMcpConnections} from "../../domain/mcp/auth"

const bodySchema = z.object({locale: z.enum(locales).optional()})

export default defineEventHandler(async (event) => {
    const auth = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const user = body.locale ? await setLocale(auth.user, body.locale) : auth.user
    return serializeAccount(user, auth.family, await listMcpConnections(auth.user._id))
})
