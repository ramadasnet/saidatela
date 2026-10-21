// Approve an extra-time request from the dashboard (decides it exactly once).
import {getTimeRequestInFamily} from "../../../data/records"
import {requireAuth} from "../../../domain/auth/session"
import {decideTimeRequest, serializeTimeRequests} from "../../../domain/time-requests/requests"
import {routeId} from "../../../utils/object-id"

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const request = await getTimeRequestInFamily(routeId(event, "id", "time request"), family._id)
    if (!request) {
        throw createError({statusCode: 404, statusMessage: "Request not found"})
    }
    const outcome = await decideTimeRequest(request, "approve", user._id)
    const [summary] = await serializeTimeRequests([outcome.request])
    if (!outcome.decidedNow) {
        throw createError({statusCode: 409, statusMessage: outcome.redirect === "already-approved" ? "This request was already approved" : outcome.redirect === "already-denied" ? "This request was already denied" : "This request has expired"})
    }
    return summary
})
