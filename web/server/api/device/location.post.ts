// Store the location reported by a device.
import {z} from "zod"
import {collections} from "../../data/collections"
import {requireDevice} from "../../domain/devices/auth"
import {recordEvent} from "../../domain/events/record"

const bodySchema = z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracyMeters: z.number().min(0).default(0),
    at: z.coerce.date().optional()
})

export default defineEventHandler(async (event) => {
    const {device, family} = await requireDevice(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const location = {latitude: body.latitude, longitude: body.longitude, accuracyMeters: body.accuracyMeters, at: body.at ?? new Date()}
    const db = await collections()
    await db.devices.updateOne({_id: device._id}, {$set: {lastLocation: location, lastSeenAt: new Date()}})
    if (device.locationRequestedAt) {
        await recordEvent(family._id, device.childId, {type: "location_updated", deviceId: device._id, at: location.at, data: {latitude: location.latitude, longitude: location.longitude, accuracyMeters: location.accuracyMeters}})
    }
    return {ok: true}
})
