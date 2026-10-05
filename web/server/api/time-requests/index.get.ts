// Pending and recent extra-time requests for the parents dashboard.
import type {TimeRequestStatus} from "~~/shared/types/domain"
import {localDate} from "~~/shared/time"
import {canonicalId, isId} from "../../data/ids"
import {listTimeRequests} from "../../data/records"
import {requireAuth} from "../../domain/auth/session"
import {expirePendingTimeRequests, serializeTimeRequests} from "../../domain/time-requests/requests"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    // Deterministic expiry on read: sweep elapsed and day-rolled-over requests so the listing never
    // shows a stale "pending" row.
    await expirePendingTimeRequests({familyId: family._id}, localDate(new Date(), family.timezone))
    const query = getQuery(event)
    const filter: {familyId: string; childId?: string; status?: TimeRequestStatus} = {familyId: family._id}
    if (typeof query.childId === "string" && query.childId) {
        if (!isId(query.childId)) {
            throw createError({statusCode: 400, statusMessage: "Invalid child id"})
        }
        filter.childId = canonicalId(query.childId)
    }
    if (query.status === "pending") {
        filter.status = "pending"
    }
    return serializeTimeRequests(await listTimeRequests(filter, 50))
})
