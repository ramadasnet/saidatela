// Accept a batch of timeline events from a device.
import {z} from "zod"
import {collections} from "../../data/collections"
import {requireDevice} from "../../domain/devices/auth"
import {filterWifiConnections, recordEvents} from "../../domain/events/record"
import {addNotification} from "../../domain/notifications/notify"
import {serializeByKey} from "../../utils/device-lock"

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
    // One batch at a time per device. Concurrent posts would otherwise filter against the same
    // lastSsid and both insert the same Wi-Fi connection.
    return serializeByKey(device._id.toHexString(), async () => {
        const db = await collections()
        const fresh = await db.devices.findOne({_id: device._id})
        const currentSsid = fresh?.lastSsid ?? device.lastSsid
        // Server-side Wi-Fi dedupe: only connecting to a different SSID than the last recorded one is an
        // event. The batch is processed in order so repeated entries collapse onto the last connection.
        const {events: reported, lastSsid} = filterWifiConnections(currentSsid, body.events)
        const accepted = await recordEvents(
            family._id,
            device.childId,
            reported.map((entry) => ({type: entry.type, at: entry.at, data: entry.data, deviceId: device._id}))
        )
        if (lastSsid !== currentSsid) {
            await db.devices.updateOne({_id: device._id}, {$set: {lastSsid: lastSsid ?? "", updatedAt: new Date()}})
        }
        // Protection disabled by tampering deserves an immediate parent notification.
        for (const entry of reported) {
            const method = entry.type === "protection_disabled" ? String(entry.data.method ?? "") : ""
            if (tamperMethods[method]) {
                await addNotification(family._id, {type: "protection_tampered", title: "Protection tampered", message: `On ${device.name} ${tamperMethods[method]}. Please check the device.`, childId: device.childId, deviceId: device._id})
            }
        }
        setResponseStatus(event, 202)
        return {accepted}
    })
})
