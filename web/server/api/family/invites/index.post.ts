// Invite another parent to the family by email.
import {z} from "zod"
import {requireOwner} from "../../../domain/auth/session"
import {inviteParent} from "../../../domain/family/manage"

const bodySchema = z.object({email: z.email()})

export default defineEventHandler(async (event) => {
    const context = await requireOwner(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const result = await inviteParent(context, body.email)
    setResponseStatus(event, 201)
    return result
})
