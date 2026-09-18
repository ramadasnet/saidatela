// One-click decision from the parent email. The token authorizes the click, then the parent
// lands on the dashboard with a banner (a second click only reports the earlier outcome).
import {collections} from "../../data/collections"
import {decideTimeRequest} from "../../domain/time-requests/requests"
import {hashSecret} from "../../utils/codes"

export default defineEventHandler(async (event) => {
    const query = getQuery(event)
    const token = typeof query.token === "string" ? query.token : ""
    const decision = query.decision === "deny" ? "deny" : query.decision === "approve" ? "approve" : null
    if (!token || !decision) {
        return sendRedirect(event, "/dashboard?timeRequest=invalid")
    }
    const db = await collections()
    let request: Awaited<ReturnType<typeof db.timeRequests.findOne>>
    try {
        request = await db.timeRequests.findOne({tokenHash: hashSecret(token)})
    } catch {
        return sendRedirect(event, "/dashboard?timeRequest=invalid")
    }
    if (!request) {
        return sendRedirect(event, "/dashboard?timeRequest=invalid")
    }
    const outcome = await decideTimeRequest(request as never as Parameters<typeof decideTimeRequest>[0], decision)
    return sendRedirect(event, `/dashboard?timeRequest=${outcome.redirect}`)
})
