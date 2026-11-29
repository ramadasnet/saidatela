// Manually trigger AI recommendations for a child, returning the cached result when still fresh.
// The child's age comes from the child settings (PATCH /api/children/:id).
import {triggerChildRecommendation} from "../../../../domain/ai/recommendations"
import {requireAuth} from "../../../../domain/auth/session"
import {requireChild} from "../../../../domain/children/access"
import {serializeChild} from "../../../../domain/children/serialize"
import {requestLocale} from "../../../../utils/i18n"

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const child = await requireChild(event, context.family._id)
    const state = await triggerChildRecommendation(context, child, {locale: requestLocale(event)})
    return {child: await serializeChild(child, context.family), state}
})
