// Apply protection state changes (pause / resume) reported by devices or requested by parents.
import type {DeviceDocument, ProtectionState} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {updateDevice} from "../../data/records"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import {recordEvent} from "../events/record"
import {addNotification} from "../notifications/notify"
import {localizedError} from "../../utils/i18n"

// Validate the mandatory auto reactivation preset of a pause.
function assertReactivatePreset(deviceId: string, minutes: number | undefined): void {
    const presets = getSettings().screenTime.reactivatePresets
    if (minutes === undefined || !presets.includes(minutes)) {
        logger.warn("Protection.disable", `Device ${deviceId}`, `Unsupported reactivation preset: ${minutes}`)
        throw localizedError(400, "server.errors.reactivationPreset", {presets: presets.join(", ")})
    }
}

// A pause the server already recorded. A device can report the same guardian code unlock on the
// heartbeat and again on POST /api/device/protection; applying it twice would duplicate the timeline
// event and would reset `reactivateAt`.
export function planProtectionDisable(current: ProtectionState, reactivateAfterMinutes: number, now: Date): {apply: boolean; protection: ProtectionState} {
    if (!current.active) {
        return {apply: false, protection: current}
    }
    return {
        apply: true,
        protection: {active: false, disabledAt: now, disabledBy: "code", reactivateAt: new Date(now.getTime() + reactivateAfterMinutes * 60 * 1000)}
    }
}

// Record the pause in the timeline and tell every parent: a guardian code may have been seen by the child.
async function recordPause(device: Doc<DeviceDocument>, reactivateAt: Date | null): Promise<void> {
    await recordEvent(device.familyId, device.childId, {type: "protection_disabled", deviceId: device._id, data: {method: "code", reactivateAt: reactivateAt?.toISOString() ?? null}})
    await addNotification(device.familyId, {
        type: "protection_paused",
        title: "server.notifications.codeUnlock.title",
        message: reactivateAt ? "server.notifications.codeUnlock.message" : "server.notifications.codeUnlock.messageManual",
        params: reactivateAt ? {device: device.name, reactivateAt: reactivateAt.toISOString()} : {device: device.name},
        childId: device.childId,
        deviceId: device._id
    })
}

// Pause protection on a device after a guardian code was accepted on it.
export async function disableProtection(device: Doc<DeviceDocument>, reactivateAfterMinutes: number | undefined): Promise<ProtectionState> {
    assertReactivatePreset(device._id, reactivateAfterMinutes)
    const now = new Date()
    const plan = planProtectionDisable(device.protection, reactivateAfterMinutes!, now)
    if (!plan.apply) {
        return plan.protection
    }
    const protection = plan.protection
    await updateDevice(device._id, {protection, updatedAt: now})
    await recordPause(device, protection.reactivateAt)
    logger.info("Protection.disable", `Device ${device._id}`, `Reactivate after ${reactivateAfterMinutes} minutes`)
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
// authoritative about what it is actually enforcing: an offline guardian code unlock may never reach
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
    // The device enforces a pause the server does not know about: a guardian code unlock whose
    // POST /api/device/protection was not delivered yet (guardian codes are verified offline).
    const reported = report.reactivateAt ? new Date(report.reactivateAt) : null
    const reactivateAt = reported && !Number.isNaN(reported.getTime()) ? reported : null
    const protection: ProtectionState = {active: false, disabledAt: now, disabledBy: "code", reactivateAt}
    await updateDevice(device._id, {protection, updatedAt: now})
    await recordPause(device, reactivateAt)
    logger.info("Protection.report", `Device ${device._id}`, "Paused as reported by the device")
    return protection
}
