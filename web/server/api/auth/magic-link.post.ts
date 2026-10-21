// Send a one time login link to the given email address.
import {z} from "zod"
import {requestMagicLink} from "../../domain/auth/magic-link"

const bodySchema = z.object({
    email: z.email(),
    redirect: z.string().optional(),
    invite: z.string().optional(),
    timezone: z.string().max(64).optional()
})

export default defineEventHandler(async (event) => {
    const body = await readValidatedBody(event, bodySchema.parse)
    await requestMagicLink(event, body.email, body.redirect, body.invite, body.timezone)
    return {sent: true}
})
