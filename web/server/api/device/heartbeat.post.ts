// Record usage and device status, then return the current device state.
import {z} from "zod"
import {localDate, secondsSinceLocalMidnight} from "~~/shared/time"
import {devicePermissions, dnsModes} from "~~/shared/types/domain"
import {getChild, getDevice, updateDevice} from "../../data/records"
import {requireDevice} from "../../domain/devices/auth"
import {applyProtectionReport} from "../../domain/devices/protection"
import {buildDeviceState} from "../../domain/devices/state"
import {batteryBaseline, heartbeatEventDedupeKey, heartbeatEvents, recordEvents, wifiHeartbeatTransition} from "../../domain/events/record"
import {appUsageMatchesChild, recordAppUsage} from "../../domain/usage/app-usage"
import {recordDeviceUsage} from "../../domain/usage/usage"
import {serializeByKey} from "../../utils/device-lock"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"

const bodySchema = z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    usedSecondsToday: z.number().min(0).max(86_400),
    foregroundApp: z.string().max(200).optional(),
    batteryLevel: z.number().min(0).max(100).optional(),
    network: z.object({type: z.string().max(20), ssid: z.string().max(64).nullable().optional(), wifiAwaySince: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional()}).optional(),
    vpn: z.object({active: z.boolean(), name: z.string().max(120).nullable().optional()}).optional(),
    protection: z.object({active: z.boolean(), reactivateAt: z.string().nullable().optional()}).optional(),
    appVersion: z.string().max(40).optional(),
    osVersion: z.string().max(40).optional(),
    // Running per-app totals for this device and date, same max semantics as usedSecondsToday.
    appUsage: z
        .array(z.object({appId: z.string().trim().min(1).max(200), usedSeconds: z.number().min(0).max(86_400)}))
        .max(500)
        .optional(),
    appUsageChildId: z.string().max(200).optional(),
    missingPermissions: z.array(z.enum(devicePermissions)).max(12).optional(),
    dnsMode: z.enum(dnsModes).optional()
})

export default defineEventHandler(async (event) => {
    const {device, child, family} = await requireDevice(event)
    const body = await readValidatedBody(event, bodySchema.parse)
    const now = new Date()
    const settings = getSettings().devices
    const today = localDate(now, family.timezone)
    const privacyMode = child.config.privacyMode
    const hasAppUsage = Boolean(body.appUsage?.length)
    const matchesChild = appUsageMatchesChild(device, body.appUsageChildId)
    if (privacyMode && (hasAppUsage || body.foregroundApp !== undefined || body.network)) {
        logger.warn("Device.heartbeat", `Device ${device._id}`, "Ignoring telemetry disabled by privacy mode")
    } else if (hasAppUsage && !matchesChild) {
        logger.warn("Device.heartbeat", `Device ${device._id}`, "Ignoring app usage for an unknown or different child")
    }
    // Only count usage for the current family day; stale reports for other days are ignored. The
    // report is clamped to the seconds elapsed so far in the family day so a buggy or compromised
    // device cannot inflate the shared counter and lock the child out on every device.
    if (body.date === today) {
        await recordDeviceUsage(family._id, child._id, device._id, today, body.usedSecondsToday, secondsSinceLocalMidnight(now, family.timezone))
        if (!privacyMode && body.appUsage?.length && matchesChild) {
            await recordAppUsage(family._id, child._id, device._id, today, body.appUsage)
        }
    } else {
        logger.debug("Device.heartbeat", `Device ${device._id}`, `Ignoring usage for ${body.date} (today is ${today})`)
    }
    // Converge the server side protection view with what the device actually enforces.
    const protection = body.protection ? await applyProtectionReport(device, body.protection, now) : device.protection
    const missingPermissions = body.missingPermissions === undefined ? undefined : [...new Set(body.missingPermissions)]
    // Low battery and lost permissions are derived from the previous heartbeat; privacy mode drops them in recordEvents.
    // One heartbeat at a time per device, compared against a fresh read, so overlapping posts cannot both
    // derive events from the same baseline. The dedupe keys are tied to that baseline, so a retry after a
    // failed device update does not write the same events twice.
    await serializeByKey(device._id, async () => {
        const [fresh, freshChild] = await Promise.all([getDevice(device._id), getChild(child._id)])
        const currentPrivacyMode = freshChild?.config.privacyMode ?? privacyMode
        if (!privacyMode && currentPrivacyMode && (body.foregroundApp !== undefined || body.network)) {
            logger.warn("Device.heartbeat", `Device ${device._id}`, "Ignoring telemetry disabled by privacy mode")
        }
        const previous = fresh ? fresh.lastHeartbeat : device.lastHeartbeat
        const reportedNetwork = currentPrivacyMode ? undefined : body.network
        const network = reportedNetwork && {type: reportedNetwork.type, ssid: reportedNetwork.ssid}
        const wifi: ReturnType<typeof wifiHeartbeatTransition> = currentPrivacyMode
            ? {events: []}
            : wifiHeartbeatTransition(previous, network, now, settings.timeline.wifiDisconnectAfterSeconds, device.platform === "android" ? reportedNetwork?.wifiAwaySince : undefined)
        const derived = heartbeatEvents(device.platform, previous, {batteryLevel: body.batteryLevel, missingPermissions}, settings.batteryLowPercent)
        derived.push(...wifi.events)
        await recordEvents(
            family._id,
            child._id,
            derived.map((entry) => ({...entry, at: entry.at ?? now, deviceId: device._id, dedupeKey: previous ? heartbeatEventDedupeKey(device._id, previous.at, entry) : undefined})),
            {privacyMode: currentPrivacyMode}
        )
        await updateDevice(device._id, {
            lastSeenAt: now,
            lastHeartbeat: {
                foregroundApp: currentPrivacyMode ? undefined : body.foregroundApp,
                batteryLevel: body.batteryLevel,
                lastBatteryLevel: body.batteryLevel ?? batteryBaseline(previous),
                network,
                wifiTimeline: wifi.baseline,
                vpn: body.vpn,
                missingPermissions,
                dnsMode: device.platform === "android" ? body.dnsMode : undefined,
                at: now
            },
            // A connection recorded here becomes the last recorded SSID, so the client's own report of it is deduplicated.
            ...(wifi.lastSsid ? {lastSsid: wifi.lastSsid} : {}),
            ...(body.appVersion ? {appVersion: body.appVersion} : {}),
            ...(body.osVersion ? {osVersion: body.osVersion} : {})
        })
    })
    return buildDeviceState({...device, protection, lastSeenAt: now}, child, family)
})
