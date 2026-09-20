// Accept a batch of timeline events from a device.
import {z} from "zod"
import {requireDevice} from "../../domain/devices/auth"
import {recordEvents} from "../../domain/events/record"
import {addNotification} from "../../domain/notifications/notify"

// Devices may only report these types; the server derives the others itself.
const eventSchema = z.object({
    type: z.enum(["wifi_connected", "vpn_connected", "protection_disabled", "protection_enabled"]),
    at: z.coerce.date(),
    data: z.record(z.string(), z.unknown()).default({})
})

const bodySchema = z.object({events: z.array(eventSchema).min(1).max(100)})

// Human readable description of the tamper methods a client may report.
const tamperMethods: Record<string, string> = {
    device_admin_removed: "the device administrator was deactivated",
    accessibility_disabled: "the accessibility service was turned off",
    authorization_revoked: "the Screen Time authorization was revoked"
}

export default defineEventHandler(async (event) => {
    const {device, family} = await requireDevice(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const accepted = await recordEvents(
        family._id,
        device.childId,
        body.events.map((entry) => ({type: entry.type, at: entry.at, data: entry.data, deviceId: device._id}))
    )
    // Protection disabled by tampering deserves an immediate parent notification.
    for (const entry of body.events) {
        const method = entry.type === "protection_disabled" ? String(entry.data.method ?? "") : ""
        if (tamperMethods[method]) {
            await addNotification(family._id, {type: "protection_tampered", title: "Protection tampered", message: `On ${device.name} ${tamperMethods[method]}. Please check the device.`, childId: device.childId, deviceId: device._id})
        }
    }
    setResponseStatus(event, 202)
    return {accepted}
})
