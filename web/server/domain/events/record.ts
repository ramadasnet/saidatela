// Persist timeline events and expose them to the dashboard.
import type {TimelineEvent} from "~~/shared/types/api"
import type {DeviceHeartbeatInfo, DevicePermission, EventDocument, EventType, Platform} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {deviceNames, getChild, insertEvent, insertEvents, listEvents} from "../../data/records"
import {isUniqueViolation} from "../../data/sql"
import logger from "../../utils/logger"

export interface EventInput {
    type: EventType
    data?: Record<string, unknown>
    at?: Date
    deviceId?: string
    // Events with an already stored key are skipped, which makes retried device batches idempotent.
    dedupeKey?: string
}

// Privacy mode keeps only protection, pairing, extra-time and privacy mode changes.
export function privacyAllowsEvent(privacyMode: boolean, type: EventType): boolean {
    return !privacyMode || ["device_paired", "device_removed", "protection_disabled", "protection_enabled", "extra_time", "bonus_used", "privacy_mode_changed"].includes(type)
}

// Store one or more events for a child. Inputs whose `dedupeKey` is already stored are skipped silently.
export async function recordEvents(familyId: string, childId: string, inputs: EventInput[]): Promise<number> {
    if (inputs.length) {
        const child = await getChild(childId)
        inputs = inputs.filter((input) => privacyAllowsEvent(child?.config.privacyMode ?? false, input.type))
    }
    if (inputs.length === 0) {
        return 0
    }
    const now = new Date()
    const documents: Doc<EventDocument>[] = inputs.map((input) => ({_id: createId(), familyId, childId, deviceId: input.deviceId, type: input.type, data: input.data ?? {}, at: input.at ?? now, createdAt: now, dedupeKey: input.dedupeKey}))
    await insertEvents(documents)
    logger.info("Events.record", `Child ${childId}`, documents.map((document) => document.type).join(", "))
    return documents.length
}

// Convenience wrapper for a single event.
export async function recordEvent(familyId: string, childId: string, input: EventInput): Promise<void> {
    await recordEvents(familyId, childId, [input])
}

// Record an event at most once for a dedupe key. A unique constraint on `dedupe_key` rejects the
// duplicates, so retries after a failure can repair the timeline without ever writing the event
// twice. Returns whether this call wrote the event.
export async function recordEventOnce(familyId: string, childId: string, input: EventInput, dedupeKey: string): Promise<boolean> {
    const child = await getChild(childId)
    if (!privacyAllowsEvent(child?.config.privacyMode ?? false, input.type)) return false
    const now = new Date()
    try {
        await insertEvent({_id: createId(), familyId, childId, deviceId: input.deviceId, type: input.type, data: input.data ?? {}, at: input.at ?? now, createdAt: now, dedupeKey})
    } catch (error: unknown) {
        if (isUniqueViolation(error)) {
            return false
        }
        throw error
    }
    logger.info("Events.record", `Child ${childId}`, input.type)
    return true
}

// Devices resend a whole batch when the response is lost, so app_used and setting_changed events are
// keyed by device, timestamp and payload. Other device event types are not keyed: Wi-Fi changes are deduped by SSID instead.
export function deviceEventDedupeKey(deviceId: string, entry: {type: string; at: Date; data: Record<string, unknown>}): string | undefined {
    if (entry.type === "app_used" && typeof entry.data.appId === "string") {
        return `app_used:${deviceId}:${entry.at.toISOString()}:${entry.data.appId}`
    }
    if (entry.type === "setting_changed" && typeof entry.data.setting === "string" && typeof entry.data.state === "string") {
        return `setting_changed:${deviceId}:${entry.at.toISOString()}:${entry.data.setting}:${entry.data.state}`
    }
    return undefined
}

type WifiTimeline = NonNullable<DeviceHeartbeatInfo["wifiTimeline"]>

// Server-side Wi-Fi dedupe (docs/device-api.md): only a connection to a different SSID than the
// device's last recorded one becomes a timeline event; reconnecting to the same network does not.
// Events without a usable SSID cannot be compared and always pass. The returned `lastSsid` is the
// SSID to persist on the device record after the batch is stored.
// The heartbeat Wi-Fi baseline (`timeline`) is reconciled too, so heartbeats and client reports never
// both record the same connection: after a recorded `wifi_disconnected`, the first reported connection
// at or after the outage is recorded even to the same SSID, and any recorded connection at or after the
// outage start ends the outage. The returned `timeline` is the baseline to persist.
export function filterWifiConnections<T extends {type: string; at?: Date; data: Record<string, unknown>}>(
    lastSsid: string | null | undefined,
    events: T[],
    timeline?: WifiTimeline
): {events: T[]; lastSsid: string | null | undefined; timeline?: WifiTimeline} {
    let ssid = lastSsid
    let baseline = timeline
    let baselineAt = timeline?.awaySince
    const kept: T[] = []
    for (const entry of events) {
        if (entry.type !== "wifi_connected") {
            kept.push(entry)
            continue
        }
        // Keep the SSID exactly as reported. Trimming would merge distinct networks such as "Home" and " Home ".
        const reported = typeof entry.data.ssid === "string" ? entry.data.ssid : ""
        const atMs = entry.at?.getTime()
        const afterOutage = Boolean(reported) && baselineAt !== undefined && atMs !== undefined && atMs >= baselineAt
        const endsOutage = afterOutage && baseline?.awaySince !== undefined
        if (!reported || reported !== ssid || (endsOutage && baseline?.disconnected)) {
            ssid = reported || ssid
            kept.push(entry)
            if (afterOutage) {
                baseline = {ssid: reported}
                baselineAt = atMs
            }
        }
    }
    return {events: kept, lastSsid: ssid, timeline: baseline}
}

// Permissions whose loss Android already reports as a `protection_disabled` tamper event.
const androidTamperPermissions: DevicePermission[] = ["device_admin", "accessibility"]

// Timeline events derived from two consecutive heartbeats: the battery crossing the low threshold and
// newly missing permissions. Nothing is derived without a previous report, so the first heartbeat after
// pairing (or the first that reports permissions) never floods the timeline.
export function heartbeatEvents(platform: Platform, previous: DeviceHeartbeatInfo | undefined, next: {batteryLevel?: number; missingPermissions?: DevicePermission[]}, lowPercent: number): EventInput[] {
    const events: EventInput[] = []
    const previousBattery = batteryBaseline(previous)
    if (previousBattery !== undefined && next.batteryLevel !== undefined && previousBattery > lowPercent && next.batteryLevel <= lowPercent) {
        events.push({type: "battery_low", data: {level: next.batteryLevel}})
    }
    if (previous?.missingPermissions && next.missingPermissions) {
        for (const permission of next.missingPermissions) {
            if (!previous.missingPermissions.includes(permission) && !(platform === "android" && androidTamperPermissions.includes(permission))) {
                events.push({type: "permission_removed", data: {permission}})
            }
        }
    }
    return events
}

// Battery level the low-battery threshold is compared against: the last reported level, kept across
// heartbeats that omit it so a gap in reports does not reset threshold tracking.
export function batteryBaseline(heartbeat: DeviceHeartbeatInfo | undefined): number | undefined {
    return heartbeat?.batteryLevel ?? heartbeat?.lastBatteryLevel
}

// Confirm a sustained outage on an off-Wi-Fi report or on return to the same SSID. A same-SSID return
// after a recorded outage is recorded here unless a client report already ended the outage (see
// filterWifiConnections). `lastSsid` is set when a connection is recorded, so the device's last recorded
// SSID stays in step and a later client report of the same connection is deduplicated.
export function wifiHeartbeatTransition(previous: DeviceHeartbeatInfo | undefined, network: DeviceHeartbeatInfo["network"], now: Date, delaySeconds: number): {baseline?: WifiTimeline; events: EventInput[]; lastSsid?: string} {
    const before = previous?.wifiTimeline ?? (previous?.network?.type === "wifi" && previous.network.ssid ? {ssid: previous.network.ssid} : undefined)
    const events: EventInput[] = []
    if (!network || !before) return {baseline: network?.type === "wifi" && network.ssid ? {ssid: network.ssid} : before, events}
    const awaySince = before.awaySince ?? now.getTime()
    const sustained = now.getTime() - awaySince >= delaySeconds * 1000
    const disconnect: EventInput = {type: "wifi_disconnected", data: {ssid: before.ssid}, at: new Date(awaySince)}
    if (network.type === "wifi") {
        const ssid = network.ssid
        if (!ssid) return {baseline: before.disconnected ? before : {ssid: before.ssid}, events}
        if (ssid === before.ssid) {
            const confirmedOnReturn = !before.disconnected && before.awaySince !== undefined && sustained
            if (confirmedOnReturn) events.push(disconnect)
            if (confirmedOnReturn || before.disconnected) {
                events.push({type: "wifi_connected", data: {ssid}, at: now})
                return {baseline: {ssid}, events, lastSsid: ssid}
            }
        }
        return {baseline: {ssid}, events}
    }
    if (before.disconnected) return {baseline: before, events}
    if (!sustained) return {baseline: {ssid: before.ssid, awaySince}, events}
    // The outage start is kept so client reports can tell a reconnection from a stale queued connection.
    return {baseline: {ssid: before.ssid, awaySince, disconnected: true}, events: [disconnect]}
}

// Heartbeat-derived events are keyed by device and the previous heartbeat they were compared against, so a
// retried heartbeat that sees the same baseline (its device update failed) cannot store the transition twice.
export function heartbeatEventDedupeKey(deviceId: string, previousAt: Date, entry: EventInput): string {
    const permission = typeof entry.data?.permission === "string" ? `:${entry.data.permission}` : ""
    return `${entry.type}:${deviceId}:${previousAt.toISOString()}${permission}`
}

// Timeline of a child, optionally filtered by device, time range and search term, newest first. Shared by the route and MCP.
export async function childTimeline(familyId: string, childId: string, filter: {deviceId?: string; before?: Date; beforeId?: string; after?: Date; search?: string}, limit: number): Promise<TimelineEvent[]> {
    return serializeEvents(await listEvents({familyId, childId, ...filter}, limit))
}

// Serialize events with the device names resolved.
export async function serializeEvents(events: EventDocument[]): Promise<TimelineEvent[]> {
    const deviceIds = [...new Set(events.filter((event) => event.deviceId).map((event) => event.deviceId!))]
    const devices = await deviceNames(deviceIds)
    const names = new Map(devices.map((device) => [device.id, device.name]))
    return events.map((event) => ({
        id: event._id!,
        childId: event.childId,
        deviceId: event.deviceId,
        deviceName: event.deviceId ? names.get(event.deviceId) : undefined,
        type: event.type,
        data: event.data,
        at: event.at.toISOString()
    }))
}
