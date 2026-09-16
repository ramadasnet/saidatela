// Accept an invitation while signed in, moving the parent into the inviting family.
import {z} from "zod"
import {requireAuth} from "../../../domain/auth/session"
import {acceptInvite} from "../../../domain/family/account"

const bodySchema = z.object({token: z.string().min(1)})

export default defineEventHandler(async (event) => {
    const {user} = await requireAuth(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const familyId = await acceptInvite(user, body.token)
    return {familyId: familyId.toHexString()}
})
