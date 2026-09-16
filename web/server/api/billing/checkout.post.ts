// Start a Stripe Checkout session for the Plus or Max plan.
import {z} from "zod"
import {requireOwner} from "../../domain/auth/session"
import {createCheckoutSession, isBillingConfigured} from "../../domain/billing/stripe"

const bodySchema = z.object({plan: z.enum(["plus", "max"])})

export default defineEventHandler(async (event) => {
    const {family, user} = await requireOwner(event)
    if (!isBillingConfigured()) {
        throw createError({statusCode: 503, statusMessage: "Billing is not configured yet"})
    }
    const body = await readValidatedBody(event, bodySchema.parse)
    return {url: await createCheckoutSession(family, user, body.plan)}
})
