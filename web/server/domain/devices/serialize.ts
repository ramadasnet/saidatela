// Build the device payload shown on the dashboard.
import type {DeviceSummary, ProtectionSummary} from "~~/shared/types/api"
import type {DeviceDocument, DeviceHeartbeatInfo, ProtectionState} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {getSettings} from "../../utils/settings"
import {isForceBlockActive} from "./force-block"
import type {PairingInfo} from "./pairing"

// Serialize the protection state with ISO dates. A pause whose reactivation time has passed is shown as active.
export function serializeProtection(protection: ProtectionState, now = new Date()): ProtectionSummary {
    if (!protection.active && protection.reactivateAt && protection.reactivateAt.getTime() <= now.getTime()) {
        return {active: true, disabledAt: null, disabledBy: null, reactivateAt: null}
    }
    return {
        active: protection.active,
        disabledAt: protection.disabledAt?.toISOString() ?? null,
        disabledBy: protection.disabledBy ?? null,
        reactivateAt: protection.reactivateAt?.toISOString() ?? null
    }
}

// Whether a device sent a heartbeat recently.
export function isDeviceOnline(device: Pick<DeviceDocument, "lastSeenAt" | "status">, now = new Date()): boolean {
    if (device.status !== "active" || !device.lastSeenAt) {
        return false
    }
    return now.getTime() - device.lastSeenAt.getTime() < getSettings().devices.heartbeat.offlineAfterMinutes * 60 * 1000
}

// Serialize a device document. Pairing info is only included right after a code was issued.
// A device the plan does not cover enforces no manual block (see buildDeviceState), so it is not shown as blocked either.
// Only paired devices count against the plan, so a pending device is never reported as covered.
export function serializeDevice(device: Doc<DeviceDocument>, pairing?: PairingInfo, now = new Date(), entitled = true): DeviceSummary {
    const forceBlocked = entitled && isForceBlockActive(device, now)
    return {
        id: device._id,
        childId: device.childId,
        name: device.name,
        platform: device.platform,
        model: device.model,
        osVersion: device.osVersion,
        appVersion: device.appVersion,
        status: device.status,
        online: isDeviceOnline(device, now),
        protection: serializeProtection(device.protection, now),
        lastSeenAt: device.lastSeenAt?.toISOString(),
        lastHeartbeat: device.lastHeartbeat ? serializeHeartbeat(device.lastHeartbeat) : undefined,
        lastLocation: device.lastLocation ? {...device.lastLocation, at: device.lastLocation.at.toISOString()} : undefined,
        locationRequestedAt: device.locationRequestedAt?.toISOString(),
        appsCount: device.apps?.length ?? 0,
        allowAllAppsUntil: device.allowAllAppsUntil && device.allowAllAppsUntil.getTime() > now.getTime() ? device.allowAllAppsUntil.toISOString() : undefined,
        forceBlocked,
        forceBlockedUntil: forceBlocked && device.forceBlockedUntil ? device.forceBlockedUntil.toISOString() : undefined,
        entitled: entitled && device.status === "active",
        pairing
    }
}

// Device status shown to guardians. The battery baseline is internal and a stale level is never displayed.
function serializeHeartbeat({lastBatteryLevel: _baseline, wifiTimeline: _wifiTimeline, ...heartbeat}: DeviceHeartbeatInfo): NonNullable<DeviceSummary["lastHeartbeat"]> {
    return {...heartbeat, at: heartbeat.at.toISOString()}
}
