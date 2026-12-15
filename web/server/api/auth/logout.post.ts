// End the current dashboard session.
import {z} from "zod"
import {destroySession} from "../../domain/auth/session"

const bodySchema = z.object({pushEndpoint: z.string().max(4096).optional()}).optional()

export default defineEventHandler(async (event) => {
    const body = await readValidatedBody(event, bodySchema.parse)
    await destroySession(event, body?.pushEndpoint)
    return {ok: true}
})
