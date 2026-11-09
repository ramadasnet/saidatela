// Store the location reported by a device.
import {z} from "zod"
import {updateDevice} from "../../data/records"
import {requireDevice} from "../../domain/devices/auth"
import {recordEvent} from "../../domain/events/record"
import {ignoreAutoLocation, locationTrigger} from "../../domain/devices/location"

const bodySchema = z.object({
    trigger: z.enum(["auto", "manual"]).optional(),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracyMeters: z.number().min(0).default(0),
    at: z.coerce.date().optional()
})

export default defineEventHandler(async (event) => {
    const {device, child, family} = await requireDevice(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const location = {latitude: body.latitude, longitude: body.longitude, accuracyMeters: body.accuracyMeters, at: body.at ?? new Date()}
    const now = new Date()
    const trigger = locationTrigger(body.trigger, device.locationRequestedAt, now)
    if (trigger === "auto") {
        const reason = ignoreAutoLocation(child.config.privacyMode, device, location, now)
        if (reason) return {ok: true, ignored: true, reason}
    }
    const saved = await updateDevice(
        device._id,
        {lastLocation: location, lastSeenAt: now, ...(trigger === "manual" ? {locationRequestedAt: null} : {lastAutoLocationAt: now})},
        trigger === "auto" ? " AND (last_auto_location_at IS NULL OR last_auto_location_at <= ?)" : "",
        trigger === "auto" ? [new Date(now.getTime() - 5 * 60_000).toISOString()] : []
    )
    if (!saved.changes) return {ok: true, ignored: true, reason: "throttled"}
    await recordEvent(family._id, device.childId, {type: "location_updated", deviceId: device._id, at: location.at, data: {trigger, latitude: location.latitude, longitude: location.longitude, accuracyMeters: location.accuracyMeters}})
    return {ok: true}
})
