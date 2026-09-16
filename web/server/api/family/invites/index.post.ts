// Invite another parent to the family by email.
import {z} from "zod"
import {requireOwner} from "../../../domain/auth/session"
import {createInvite} from "../../../domain/family/account"
import {serializeFamily} from "../../../domain/family/serialize"
import {isMailConfigured, sendMail} from "../../../domain/mail/send"
import {inviteEmail} from "../../../domain/mail/templates"
import {generateOpaqueToken} from "../../../utils/codes"
import {getSettings} from "../../../utils/settings"

const bodySchema = z.object({email: z.email()})

export default defineEventHandler(async (event) => {
    const {family, user} = await requireOwner(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const token = generateOpaqueToken(32)
    await createInvite(family, user._id, body.email, token)
    const link = `${getSettings().app.url}/invite?token=${encodeURIComponent(token)}`
    if (isMailConfigured()) {
        await sendMail({to: body.email, ...inviteEmail(link, user.displayName || user.email, family.name)})
    }
    setResponseStatus(event, 201)
    // The link is returned so the owner can share it manually when email is not configured.
    return {family: await serializeFamily(family), link: isMailConfigured() ? undefined : link}
})
