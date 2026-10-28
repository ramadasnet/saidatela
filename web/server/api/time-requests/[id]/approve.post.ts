// Approve an extra-time request from the dashboard (decides it exactly once).
import {requireAuth} from "../../../domain/auth/session"
import {decideFamilyTimeRequest} from "../../../domain/time-requests/requests"

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    return decideFamilyTimeRequest(context, getRouterParam(event, "id") ?? "", "approve")
})
