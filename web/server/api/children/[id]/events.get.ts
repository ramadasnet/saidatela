// Timeline of events for a child, optionally filtered by device.
import {z} from "zod"
import {collections} from "../../../data/collections"
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {serializeEvents} from "../../../domain/events/record"
import {parseObjectId} from "../../../utils/object-id"

const querySchema = z.object({
    deviceId: z.string().optional(),
    before: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50)
})

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const child = await requireChild(event, family._id)
    const query = await getValidatedQuery(event, querySchema.parse)
    const db = await collections()
    const filter: Record<string, unknown> = {childId: child._id}
    if (query.deviceId) {
        filter.deviceId = parseObjectId(query.deviceId, "device")
    }
    if (query.before) {
        filter.at = {$lt: new Date(query.before)}
    }
    const events = await db.events.find(filter).sort({at: -1}).limit(query.limit).toArray()
    return serializeEvents(events)
})
