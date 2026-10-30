// Open the Creem customer portal for the family owner.
import {requireOwner} from "../../domain/auth/session"
import {createPortalSession} from "../../domain/billing/creem"

export default defineEventHandler(async (event) => {
    const {family} = await requireOwner(event)
    return {url: await createPortalSession(family)}
})
