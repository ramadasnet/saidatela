// Timeline of events for a child, optionally filtered by device.
import {z} from "zod"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {childTimeline} from "../../../domain/events/record"
import {parseId} from "../../../utils/object-id"

const querySchema = z.object({
    deviceId: z.string().optional(),
    before: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50)
})

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const child = await requireChild(event, context.family._id)
    const query = await getValidatedQuery(event, querySchema.parse)
    return childTimeline(context.family._id, child._id, {deviceId: query.deviceId ? parseId(query.deviceId, "device") : undefined, before: query.before ? new Date(query.before) : undefined}, query.limit)
})
