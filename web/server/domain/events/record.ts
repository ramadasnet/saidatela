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
    return !privacyMode || ["device_paired", "device_removed", "protection_disabled", "protection_enabled", "extra_time", "extra_time_revoked", "bonus_used", "privacy_mode_changed"].includes(type)
}

// Store one or more events for a child. Inputs whose `dedupeKey` is already stored are skipped silently.
// Only directly reported device events are warned about when privacy mode filters them. Callers passing
// `options.privacyMode` must pass a value refreshed inside the same critical section as baseline filtering.
export async function recordEvents(familyId: string, childId: string, inputs: EventInput[], options?: {sourceDeviceId?: string; privacyMode?: boolean}): Promise<number> {
    if (inputs.length) {
        const privacyMode = options?.privacyMode ?? (await getChild(childId))?.config.privacyMode ?? false
        const allowed = inputs.filter((input) => privacyAllowsEvent(privacyMode, input.type))
        if (options?.sourceDeviceId && allowed.length < inputs.length) {
            logger.warn("Events.record", `Device ${options.sourceDeviceId}`, `Ignoring events disabled by privacy mode (${inputs.length - allowed.length})`)
        }
        inputs = allowed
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
// keyed by device, timestamp and payload, and a wifi_disconnected derived from a reconnection report by device and
// outage start. Other device event types are not keyed: Wi-Fi changes are deduped by SSID instead.
export function deviceEventDedupeKey(deviceId: string, entry: {type: string; at: Date; data: Record<string, unknown>}): string | undefined {
    if (entry.type === "wifi_disconnected") {
        return `wifi_disconnected:${deviceId}:${entry.at.toISOString()}`
    }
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
// both record the same connection. Every named report at or after what the baseline already reflects
// (the outage start, else its last observation) becomes the baseline, which seeds it for clients whose
// heartbeats carry no SSID; an older queued report never moves it back. After a recorded
// `wifi_disconnected`, the first such report is recorded even to the same SSID. A same-SSID report during
// an unconfirmed outage is the reconnection: it confirms the outage (recording both events) only when the
// device was away for `delaySeconds`, and ends it silently otherwise. The returned `timeline` is the
// baseline to persist.
export function filterWifiConnections<T extends {type: string; at?: Date; data: Record<string, unknown>}>(
    lastSsid: string | null | undefined,
    events: T[],
    timeline?: WifiTimeline,
    delaySeconds = 0
): {events: T[]; lastSsid: string | null | undefined; timeline?: WifiTimeline} {
    let ssid = lastSsid
    let baseline = timeline
    const kept: T[] = []
    for (const entry of events) {
        if (entry.type !== "wifi_connected") {
            kept.push(entry)
            continue
        }
        // Keep the SSID exactly as reported. Trimming would merge distinct networks such as "Home" and " Home ".
        const reported = typeof entry.data.ssid === "string" ? entry.data.ssid : ""
        const atMs = entry.at?.getTime()
        const since = baseline?.awaySince ?? baseline?.observedAt
        const current = Boolean(reported) && atMs !== undefined && (since === undefined || atMs >= since)
        let reconnection = false
        if (current && baseline?.disconnected) {
            reconnection = true
        } else if (current && baseline?.awaySince !== undefined && reported === baseline.ssid) {
            // A heartbeat that already saw the device back bounds the reconnection time, whatever the device clock says.
            const returnedAt = Math.min(atMs!, baseline.returnedAt ?? atMs!)
            if (returnedAt - baseline.awaySince >= delaySeconds * 1000) {
                kept.push({...entry, type: "wifi_disconnected", at: new Date(baseline.awaySince), data: {ssid: baseline.ssid}} as T)
                reconnection = true
            }
        }
        if (!reported || reported !== ssid || reconnection) {
            ssid = reported || ssid
            kept.push(entry)
        }
        if (current) {
            baseline = {ssid: reported, observedAt: atMs}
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

// Confirm a sustained outage on a later off-Wi-Fi report. A heartbeat back on Wi-Fi never confirms one:
// it may arrive long after the reconnection (idle heartbeats are minutes apart), so it only marks the
// outage as returned, and the client's own reconnection report, with its timestamp, can still confirm it
// (see filterWifiConnections). The next off-Wi-Fi report then starts a new outage. A same-SSID return
// after a recorded outage is recorded here unless a client report already ended the outage. `lastSsid`
// is set when a connection is recorded, so the device's last recorded SSID stays in step and a later
// client report of the same connection is deduplicated.
export function wifiHeartbeatTransition(previous: DeviceHeartbeatInfo | undefined, network: DeviceHeartbeatInfo["network"], now: Date, delaySeconds: number, wifiAwaySince?: number): {baseline?: WifiTimeline; events: EventInput[]; lastSsid?: string} {
    const nowMs = now.getTime()
    const before = previous?.wifiTimeline ?? (previous?.network?.type === "wifi" && previous.network.ssid ? {ssid: previous.network.ssid} : undefined)
    const events: EventInput[] = []
    const named = network?.type === "wifi" && network.ssid ? network.ssid : undefined
    if (!network || !before) return {baseline: named ? {ssid: named, observedAt: nowMs} : before, events}
    const pending = before.awaySince !== undefined && !before.disconnected
    if (network.type === "wifi") {
        // Back on Wi-Fi (the same SSID, or one this heartbeat cannot name) during an unconfirmed outage.
        if (pending && (!named || named === before.ssid)) return {baseline: {...before, returnedAt: before.returnedAt ?? nowMs}, events}
        if (!named) return {baseline: before, events}
        if (named === before.ssid && before.disconnected) {
            events.push({type: "wifi_connected", data: {ssid: named}, at: now})
            return {baseline: {ssid: named, observedAt: nowMs}, events, lastSsid: named}
        }
        return {baseline: {ssid: named, observedAt: nowMs}, events}
    }
    if (before.disconnected) return {baseline: before, events}
    const lastSeenOnWifi = before.returnedAt ?? before.observedAt ?? (previous?.network?.type === "wifi" ? previous.at.getTime() : undefined)
    const start = wifiAwaySince === undefined ? nowMs : Math.min(nowMs, Math.max(wifiAwaySince, lastSeenOnWifi ?? wifiAwaySince))
    const awaySince = pending && before.returnedAt === undefined ? before.awaySince! : start
    if (nowMs - awaySince < delaySeconds * 1000) return {baseline: {ssid: before.ssid, awaySince}, events}
    // The outage start is kept so client reports can tell a reconnection from a stale queued connection.
    return {baseline: {ssid: before.ssid, awaySince, disconnected: true}, events: [{type: "wifi_disconnected", data: {ssid: before.ssid}, at: new Date(awaySince)}]}
}

// Heartbeat-derived events are keyed by device and the previous heartbeat they were compared against, so a
// retried heartbeat that sees the same baseline (its device update failed) cannot store the transition twice.
export function heartbeatEventDedupeKey(deviceId: string, previousAt: Date, entry: EventInput): string {
    const permission = typeof entry.data?.permission === "string" ? `:${entry.data.permission}` : ""
    return `${entry.type}:${deviceId}:${previousAt.toISOString()}${permission}`
}

// Timeline of a child, optionally filtered by device, time range and search term, newest first. Shared by the route and MCP.
export async function childTimeline(familyId: string, childId: string, filter: {deviceId?: string; before?: Date; beforeId?: string; after?: Date; search?: string; retentionDays?: number}, limit: number, now = new Date()): Promise<TimelineEvent[]> {
    const {retentionDays, ...rest} = filter
    if (retentionDays !== undefined) {
        const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000)
        rest.after = rest.after && rest.after > cutoff ? rest.after : cutoff
    }
    return serializeEvents(await listEvents({familyId, childId, ...rest}, limit))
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
