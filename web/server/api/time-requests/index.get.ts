// Pending and recent extra-time requests for the parents dashboard.
import {ObjectId} from "mongodb"
import type {TimeRequestStatus} from "~~/shared/types/domain"
import {localDate} from "~~/shared/time"
import {collections} from "../../data/collections"
import {requireAuth} from "../../domain/auth/session"
import {expirePendingTimeRequests, serializeTimeRequests} from "../../domain/time-requests/requests"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const db = await collections()
    // Deterministic expiry on read: sweep elapsed and day-rolled-over requests so the listing never
    // shows a stale "pending" row.
    await expirePendingTimeRequests({familyId: family._id}, localDate(new Date(), family.timezone))
    const query = getQuery(event)
    const filter: {familyId: ObjectId; childId?: ObjectId; status?: TimeRequestStatus} = {familyId: family._id}
    if (typeof query.childId === "string" && query.childId) {
        if (!ObjectId.isValid(query.childId)) {
            throw createError({statusCode: 400, statusMessage: "Invalid child id"})
        }
        filter.childId = new ObjectId(query.childId)
    }
    if (query.status === "pending") {
        filter.status = "pending"
    }
    const requests = await db.timeRequests.find(filter).sort({createdAt: -1}).limit(50).toArray()
    return serializeTimeRequests(requests as never as Parameters<typeof serializeTimeRequests>[0])
})
