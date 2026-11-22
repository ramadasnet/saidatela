// Manually trigger AI recommendations for a child, returning the cached result when still fresh.
import {z} from "zod"
import {triggerChildRecommendation} from "../../../../domain/ai/recommendations"
import {requireAuth} from "../../../../domain/auth/session"
import {requireChild} from "../../../../domain/children/access"
import {serializeChild} from "../../../../domain/children/serialize"
import {getChild} from "../../../../data/records"
import {requestLocale} from "../../../../utils/i18n"

const bodySchema = z.object({
    age: z.number().int().min(1).max(25).optional()
})

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const child = await requireChild(event, context.family._id)
    const raw = (await readBody(event).catch(() => undefined)) ?? {}
    const body = bodySchema.parse(raw)
    const state = await triggerChildRecommendation(context, child, body.age, {locale: requestLocale(event)})
    const freshChild = (await getChild(child._id)) ?? child
    return {child: await serializeChild(freshChild, context.family), state}
})
