// Approve an extra-time request from the dashboard (decides it exactly once).
import {collections} from "../../../data/collections"
import {requireAuth} from "../../../domain/auth/session"
import {decideTimeRequest, serializeTimeRequests} from "../../../domain/time-requests/requests"
import {routeObjectId} from "../../../utils/object-id"

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const db = await collections()
    const request = await db.timeRequests.findOne({_id: routeObjectId(event, "id", "time request"), familyId: family._id})
    if (!request) {
        throw createError({statusCode: 404, statusMessage: "Request not found"})
    }
    const outcome = await decideTimeRequest(request as never as Parameters<typeof decideTimeRequest>[0], "approve", user._id)
    const [summary] = await serializeTimeRequests([outcome.request])
    if (!outcome.decidedNow) {
        throw createError({statusCode: 409, statusMessage: outcome.redirect === "already-approved" ? "This request was already approved" : outcome.redirect === "already-denied" ? "This request was already denied" : "This request has expired"})
    }
    return summary
})
