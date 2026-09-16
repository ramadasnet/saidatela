// Receive Stripe webhook events (signature verified, idempotent).
import {handleWebhook} from "../../domain/billing/stripe"

export default defineEventHandler(async (event) => {
    const signature = getHeader(event, "stripe-signature")
    if (!signature) {
        throw createError({statusCode: 400, statusMessage: "Missing Stripe signature"})
    }
    const rawBody = (await readRawBody(event, "utf8")) ?? ""
    await handleWebhook(rawBody, signature)
    return {received: true}
})
