// Start a Creem checkout for the Plus or Max plan.
import {z} from "zod"
import {requireOwner} from "../../domain/auth/session"
import {createCheckoutSession, isBillingConfigured} from "../../domain/billing/creem"
import {localizedError} from "../../utils/i18n"

const bodySchema = z.object({plan: z.enum(["plus", "max"])})

export default defineEventHandler(async (event) => {
    const {family, user} = await requireOwner(event)
    if (!isBillingConfigured()) {
        throw localizedError(503, "server.errors.billingNotConfigured")
    }
    const body = await readValidatedBody(event, bodySchema.parse)
    return {url: await createCheckoutSession(family, user, body.plan)}
})
