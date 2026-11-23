// Read the latest cached AI recommendation and cache status for a child (never triggers an AI request).
import {getChildRecommendationState} from "../../../../domain/ai/recommendations"
import {requireAuth} from "../../../../domain/auth/session"
import {requireChild} from "../../../../domain/children/access"

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const child = await requireChild(event, context.family._id)
    return getChildRecommendationState(context.family, child._id)
})
