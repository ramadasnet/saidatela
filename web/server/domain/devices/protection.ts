// Apply protection state changes (pause / resume) reported by devices or requested by parents.
import type {DeviceDocument, ProtectionMethod, ProtectionState} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {updateDevice} from "../../data/records"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import {recordEvent} from "../events/record"
import {addNotification} from "../notifications/notify"
import {localizedError} from "../../utils/i18n"

// Validate the auto reactivation preset for the method used.
export function assertReactivatePreset(method: ProtectionMethod, minutes: number | undefined): void {
    const presets = method === "pin" ? getSettings().screenTime.reactivatePresetsPin : getSettings().screenTime.reactivatePresetsCode
    if (method === "pin" && minutes === undefined) {
        throw localizedError(400, "server.errors.pinNeedsReactivation")
    }
    if (minutes !== undefined && !presets.includes(minutes)) {
        throw localizedError(400, "server.errors.reactivationPreset", {presets: presets.join(", ")})
    }
}

// A pause the server already recorded for this method. Android reports the same PIN unlock on the
// heartbeat and again on POST /api/device/protection; applying it twice would duplicate the timeline
// event and the parent notification and would reset `reactivateAt`.
export function planProtectionDisable(current: ProtectionState, method: ProtectionMethod, reactivateAfterMinutes: number | undefined, now: Date): {apply: boolean; protection: ProtectionState} {
    if (!current.active && current.disabledBy === method) {
        return {apply: false, protection: current}
    }
    return {
        apply: true,
        protection: {
            active: false,
            disabledAt: now,
            disabledBy: method,
            reactivateAt: reactivateAfterMinutes ? new Date(now.getTime() + reactivateAfterMinutes * 60 * 1000) : null
        }
    }
}

// Pause protection on a device and record the timeline event (and the parent notification for PIN unlocks).
export async function disableProtection(device: Doc<DeviceDocument>, method: ProtectionMethod, reactivateAfterMinutes: number | undefined): Promise<ProtectionState> {
    assertReactivatePreset(method, reactivateAfterMinutes)
    const now = new Date()
    const plan = planProtectionDisable(device.protection, method, reactivateAfterMinutes, now)
    if (!plan.apply) {
        return plan.protection
    }
    const protection = plan.protection
    await updateDevice(device._id, {protection, updatedAt: now})
    await recordEvent(device.familyId, device.childId, {type: "protection_disabled", deviceId: device._id, data: {method, reactivateAt: protection.reactivateAt?.toISOString() ?? null}})
    if (method === "pin") {
        await addNotification(device.familyId, {
            type: "protection_disabled_pin",
            title: "server.notifications.pinUnlock.title",
            message: "server.notifications.pinUnlock.message",
            params: {device: device.name, minutes: reactivateAfterMinutes ?? 0},
            childId: device.childId,
            deviceId: device._id
        })
    }
    logger.info("Protection.disable", `Device ${device._id}`, method, reactivateAfterMinutes ? `Reactivate after ${reactivateAfterMinutes} minutes` : "Manual reactivation")
    return protection
}

// Resume protection on a device.
export async function enableProtection(device: Doc<DeviceDocument>, method: "auto" | "manual" | "parent"): Promise<ProtectionState> {
    const now = new Date()
    const protection: ProtectionState = {active: true, disabledAt: null, disabledBy: null, reactivateAt: null}
    await updateDevice(device._id, {protection, updatedAt: now})
    if (!device.protection.active) {
        await recordEvent(device.familyId, device.childId, {type: "protection_enabled", deviceId: device._id, data: {method}})
    }
    logger.info("Protection.enable", `Device ${device._id}`, method)
    return protection
}

// Apply the protection state a device reports in its heartbeat (docs/device-api.md). The device is
// authoritative about what it is actually enforcing: an offline PIN unlock may never reach
// /api/device/protection, so the server converges to the reported state here. Real transitions reuse
// the normal protection semantics, so timeline events and parent notifications are recorded once.
export async function applyProtectionReport(device: Doc<DeviceDocument>, report: {active: boolean; reactivateAt?: string | null}, now = new Date()): Promise<ProtectionState> {
    const current = device.protection
    if (report.active) {
        if (current.active) {
            return current
        }
        // Protection resumed on the device: a passed auto reactivation timer, else a manual resume.
        const method = current.reactivateAt && current.reactivateAt.getTime() <= now.getTime() ? "auto" : "manual"
        return enableProtection(device, method)
    }
    if (!current.active) {
        // Already paused: the server owns the reactivation timer, keep it.
        return current
    }
    // The device enforces a pause the server does not know about. Online code pauses always go
    // through /api/device/deactivate, so this is an offline PIN unlock (possibly never delivered).
    const reported = report.reactivateAt ? new Date(report.reactivateAt) : null
    const reactivateAt = reported && !Number.isNaN(reported.getTime()) ? reported : null
    const protection: ProtectionState = {active: false, disabledAt: now, disabledBy: "pin", reactivateAt}
    await updateDevice(device._id, {protection, updatedAt: now})
    await recordEvent(device.familyId, device.childId, {type: "protection_disabled", deviceId: device._id, data: {method: "pin", reactivateAt: protection.reactivateAt?.toISOString() ?? null}})
    await addNotification(device.familyId, {
        type: "protection_disabled_pin",
        title: "server.notifications.pinUnlock.title",
        message: reactivateAt ? "server.notifications.pinUnlock.messageUntil" : "server.notifications.pinUnlock.messageManual",
        params: reactivateAt ? {device: device.name, reactivateAt: reactivateAt.toISOString()} : {device: device.name},
        childId: device.childId,
        deviceId: device._id
    })
    logger.info("Protection.report", `Device ${device._id}`, "pin", "Paused as reported by the device")
    return protection
}
