// Timeline of events for a child, optionally filtered by device, time range (`before` / `after`) and search term (`q`).
import {z} from "zod"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {childTimeline} from "../../../domain/events/record"
import {effectiveTimelineRetentionDays} from "../../../domain/family/entitlement"
import {parseId} from "../../../utils/object-id"

const querySchema = z.object({
    deviceId: z.string().optional(),
    before: z.coerce.date().optional(),
    beforeId: z.string().min(1).max(100).optional(),
    after: z.coerce.date().optional(),
    q: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50)
})

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const child = await requireChild(event, context.family._id)
    const query = await getValidatedQuery(event, querySchema.parse)
    return childTimeline(
        context.family._id,
        child._id,
        {
            deviceId: query.deviceId ? parseId(query.deviceId, "device") : undefined,
            before: query.before,
            beforeId: query.beforeId,
            after: query.after,
            search: query.q || undefined,
            retentionDays: effectiveTimelineRetentionDays(context.family)
        },
        query.limit
    )
})
