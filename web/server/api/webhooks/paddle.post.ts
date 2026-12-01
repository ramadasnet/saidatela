// Receive Paddle webhook events (signature verified, idempotent).
import {handleWebhook} from "../../domain/billing/paddle"

export default defineEventHandler(async (event) => {
    const signature = getHeader(event, "paddle-signature")
    if (!signature) {
        throw createError({statusCode: 400, statusMessage: "Missing Paddle signature"})
    }
    const rawBody = (await readRawBody(event, "utf8")) ?? ""
    await handleWebhook(rawBody, signature)
    return {received: true}
})
