// Latest weekly AI recommendation of each child (empty while the advice is off or not in the plan).
import {listFamilyRecommendations} from "../../domain/ai/recommendations"
import {requireAuth} from "../../domain/auth/session"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    return listFamilyRecommendations(family)
})
