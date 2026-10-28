// Pending and recent extra-time requests for the parents dashboard.
import {requireAuth} from "../../domain/auth/session"
import {listFamilyTimeRequests} from "../../domain/time-requests/requests"
import {parseId} from "../../utils/object-id"

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const query = getQuery(event)
    return listFamilyTimeRequests(context, {
        childId: typeof query.childId === "string" && query.childId ? parseId(query.childId, "child id") : undefined,
        pendingOnly: query.status === "pending"
    })
})
