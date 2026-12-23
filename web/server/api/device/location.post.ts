// Store the location reported by a device.
import {z} from "zod"
import {getDevice, updateDevice} from "../../data/records"
import {locationAddressCondition, locationSaveCondition} from "../../data/rows"
import {requireDevice} from "../../domain/devices/auth"
import {recordEvent} from "../../domain/events/record"
import {ignoreAutoLocation, locationFixTime, locationTrigger, staleLocation} from "../../domain/devices/location"

import {planLimits} from "../../domain/family/entitlement"
import {geocodedAddress} from "../../domain/devices/geocode"
import logger from "../../utils/logger"

const bodySchema = z.object({
    address: z.string().trim().max(200).optional(),
    trigger: z.enum(["auto", "manual"]).optional(),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracyMeters: z.number().min(0).default(0),
    at: z.coerce.date().optional()
})

export default defineEventHandler(async (event) => {
    const {device, child, family} = await requireDevice(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const now = new Date()
    const location = {latitude: body.latitude, longitude: body.longitude, accuracyMeters: body.accuracyMeters, at: locationFixTime(body.at, now)}
    const trigger = locationTrigger(body.trigger, device.locationRequestedAt, now)
    if (staleLocation(device.lastLocation, location, now)) return {ok: true, ignored: true, reason: "stale"}
    if (trigger === "auto") {
        const reason = ignoreAutoLocation(child.config.privacyMode, device, location, now, planLimits(family).autoLocation)
        if (reason === "privacy_mode" || reason === "plan") {
            logger.warn("Device.location", `Device ${device._id}`, `Ignoring automatic location: ${reason}`)
        }
        if (reason) return {ok: true, ignored: true, reason}
    }
    const condition = locationSaveCondition(location, now, trigger === "auto" ? new Date(now.getTime() - 5 * 60_000) : undefined)
    const saved = await updateDevice(device._id, {lastLocation: location, lastSeenAt: now, ...(trigger === "manual" ? {locationRequestedAt: null} : {lastAutoLocationAt: now})}, condition.sql, condition.params)
    if (!saved.changes) {
        const current = await getDevice(device._id)
        return {ok: true, ignored: true, reason: staleLocation(current?.lastLocation, location, now) ? "stale" : "throttled"}
    }
    const address = await geocodedAddress(location.latitude, location.longitude, body.address)
    if (address) {
        const match = locationAddressCondition(location)
        await updateDevice(device._id, {lastLocation: {...location, address}}, match.sql, match.params)
    }
    await recordEvent(family._id, device.childId, {
        type: "location_updated",
        deviceId: device._id,
        at: location.at,
        data: {trigger, ...(address ? {address} : {}), latitude: location.latitude, longitude: location.longitude, accuracyMeters: location.accuracyMeters}
    })
    return {ok: true}
})
