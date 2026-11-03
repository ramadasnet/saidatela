// Update the signed-in parent's account preferences.
import {z} from "zod"
import {locales} from "~~/shared/i18n"
import {serializeAccount, setLocale, setMcpEnabled} from "../../domain/account/preferences"
import {requireAuth} from "../../domain/auth/session"

const bodySchema = z.object({mcpEnabled: z.boolean().optional(), locale: z.enum(locales).optional()})

export default defineEventHandler(async (event) => {
    const auth = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const user = body.locale ? await setLocale(auth.user, body.locale) : auth.user
    return body.mcpEnabled === undefined ? serializeAccount(user, auth.family) : setMcpEnabled(user, auth.family, body.mcpEnabled)
})
