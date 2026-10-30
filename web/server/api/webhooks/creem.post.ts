// Receive Creem webhook events (signature verified, idempotent).
import {handleWebhook} from "../../domain/billing/creem"

export default defineEventHandler(async (event) => {
    const signature = getHeader(event, "creem-signature")
    if (!signature) {
        throw createError({statusCode: 400, statusMessage: "Missing Creem signature"})
    }
    const rawBody = (await readRawBody(event, "utf8")) ?? ""
    await handleWebhook(rawBody, signature)
    return {received: true}
})
