// Apply one recommended action from the child's cached AI recommendation in one click.
import {applyRecommendationAction} from "../../../../../../domain/ai/recommendations"
import {requireAuth} from "../../../../../../domain/auth/session"
import {requireChild} from "../../../../../../domain/children/access"
import {localizedError} from "../../../../../../utils/i18n"

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const child = await requireChild(event, context.family._id)
    const actionId = getRouterParam(event, "actionId") ?? ""
    if (!actionId) {
        throw localizedError(400, "server.errors.invalidId")
    }
    return applyRecommendationAction(event, context, child, actionId)
})
