// Update the signed-in parent's account preferences.
import {z} from "zod"
import {setMcpEnabled} from "../../domain/account/preferences"
import {requireAuth} from "../../domain/auth/session"

const bodySchema = z.object({mcpEnabled: z.boolean()})

export default defineEventHandler(async (event) => {
    const {user, family} = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    return setMcpEnabled(user, family, body.mcpEnabled)
})
