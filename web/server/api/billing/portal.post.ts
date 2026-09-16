// Open the Stripe Customer Portal for the family owner.
import {requireOwner} from "../../domain/auth/session"
import {createPortalSession} from "../../domain/billing/stripe"

export default defineEventHandler(async (event) => {
    const {family} = await requireOwner(event)
    return {url: await createPortalSession(family)}
})
