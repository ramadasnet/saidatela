// Accept a batch of timeline events from a device.
import type {MessageKey} from "~~/shared/i18n"
import {z} from "zod"
import {deviceSettings} from "~~/shared/types/domain"
import {getChild, getDevice, updateDevice} from "../../data/records"
import {requireDevice} from "../../domain/devices/auth"
import {deviceEventDedupeKey, filterWifiConnections, recordEvents} from "../../domain/events/record"
import {addNotification} from "../../domain/notifications/notify"
import {serializeByKey} from "../../utils/device-lock"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"

// Devices may only report these types; the server derives the others itself.
const eventSchema = z.object({
    type: z.enum(["wifi_connected", "vpn_connected", "protection_disabled", "protection_enabled"]),
    at: z.coerce.date(),
    data: z.record(z.string(), z.unknown()).default({})
})

const appUsedSchema = z.object({
    type: z.literal("app_used"),
    at: z.coerce.date(),
    data: z.object({appId: z.string().trim().min(1).max(200), name: z.string().trim().max(120).optional()})
})

// A device setting (location services, Wi-Fi, mobile data) turned on or off.
const settingChangedSchema = z.object({
    type: z.literal("setting_changed"),
    at: z.coerce.date(),
    data: z.object({setting: z.enum(deviceSettings), state: z.enum(["on", "off"])})
})

const bodySchema = z.object({
    events: z
        .array(z.discriminatedUnion("type", [eventSchema, appUsedSchema, settingChangedSchema]))
        .min(1)
        .max(100)
})

// Notification text of each tamper method a client may report.
const tamperMethods: Record<string, MessageKey> = {
    device_admin_removed: "server.notifications.tampered.device_admin_removed",
    accessibility_disabled: "server.notifications.tampered.accessibility_disabled",
    authorization_revoked: "server.notifications.tampered.authorization_revoked",
    service_stopped: "server.notifications.tampered.service_stopped"
}

export default defineEventHandler(async (event) => {
    const {device, child, family} = await requireDevice(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const events = body.events.filter((entry) => {
        if (entry.type === "app_used" || entry.type === "setting_changed") return device.platform === "android"
        if (entry.type === "protection_enabled") return false
        if (entry.type === "protection_disabled") return typeof entry.data.method === "string" && Object.hasOwn(tamperMethods, entry.data.method)
        return true
    })
    if (events.length < body.events.length) {
        logger.warn("Device.events", `Device ${device._id}`, `Ignoring ${body.events.length - events.length} unsupported events`)
    }
    // One batch at a time per device. Concurrent posts would otherwise filter against the same
    // lastSsid and both insert the same Wi-Fi connection.
    return serializeByKey(device._id, async () => {
        const [fresh, freshChild] = await Promise.all([getDevice(device._id), getChild(device.childId)])
        const privacyMode = freshChild?.config.privacyMode ?? child.config.privacyMode
        const currentSsid = fresh?.lastSsid ?? device.lastSsid
        const heartbeat = fresh ? fresh.lastHeartbeat : device.lastHeartbeat
        // Server-side Wi-Fi dedupe: only connecting to a different SSID than the last recorded one is an
        // event. The batch is processed in order so repeated entries collapse onto the last connection.
        // The heartbeat Wi-Fi baseline is reconciled in the same pass (same per-device lock as heartbeats).
        const {
            events: reported,
            lastSsid,
            timeline
        } = privacyMode ? {events, lastSsid: currentSsid, timeline: heartbeat?.wifiTimeline} : filterWifiConnections(currentSsid, events, heartbeat?.wifiTimeline, getSettings().devices.timeline.wifiDisconnectAfterSeconds)
        const accepted = await recordEvents(
            family._id,
            device.childId,
            reported.map((entry) => ({type: entry.type, at: entry.at, data: entry.data, deviceId: device._id, dedupeKey: deviceEventDedupeKey(device._id, entry)})),
            {sourceDeviceId: device._id, privacyMode}
        )
        const timelineChanged = Boolean(heartbeat) && timeline !== heartbeat?.wifiTimeline
        if (lastSsid !== currentSsid || timelineChanged) {
            await updateDevice(device._id, {
                ...(lastSsid !== currentSsid ? {lastSsid: lastSsid ?? ""} : {}),
                ...(heartbeat && timelineChanged ? {lastHeartbeat: {...heartbeat, wifiTimeline: timeline}} : {}),
                updatedAt: new Date()
            })
        }
        // Protection disabled by tampering deserves an immediate parent notification.
        for (const entry of reported) {
            if (entry.type === "protection_disabled" && typeof entry.data.method === "string") {
                const message = tamperMethods[entry.data.method]!
                await addNotification(family._id, {type: "protection_tampered", title: "server.notifications.tampered.title", message, params: {device: device.name}, childId: device.childId, deviceId: device._id})
            }
        }
        setResponseStatus(event, 202)
        return {accepted}
    })
})
