// Buy the Plus or Max plan: a Stripe checkout, or a plan change on the running subscription once the owner approved its cost.
import {z} from "zod"
import {requireOwner} from "../../domain/auth/session"
import {isBillingConfigured, startCheckout} from "../../domain/billing/stripe"
import {localizedError} from "../../utils/i18n"

const bodySchema = z.object({plan: z.enum(["plus", "max"]), approved: z.number().nonnegative().optional()})

export default defineEventHandler(async (event) => {
    const {family, user} = await requireOwner(event)
    if (!isBillingConfigured()) {
        throw localizedError(503, "server.errors.billingNotConfigured")
    }
    const body = await readValidatedBody(event, bodySchema.parse)
    return startCheckout(family, user, body.plan, body.approved)
})
