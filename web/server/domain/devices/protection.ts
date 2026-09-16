// Apply protection state changes (pause / resume) reported by devices or requested by parents.
import type {ObjectId} from "mongodb"
import type {DeviceDocument, ProtectionMethod, ProtectionState} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"
import {recordEvent} from "../events/record"
import {addNotification} from "../notifications/notify"

// Validate the auto reactivation preset for the method used.
export function assertReactivatePreset(method: ProtectionMethod, minutes: number | undefined): void {
    const presets = method === "pin" ? getSettings().screenTime.reactivatePresetsPin : getSettings().screenTime.reactivatePresetsCode
    if (method === "pin" && minutes === undefined) {
        throw createError({statusCode: 400, statusMessage: "Auto reactivation is mandatory when unlocking with a PIN"})
    }
    if (minutes !== undefined && !presets.includes(minutes)) {
        throw createError({statusCode: 400, statusMessage: `Auto reactivation must be one of ${presets.join(", ")} minutes`})
    }
}

// Pause protection on a device and record the timeline event (and the parent notification for PIN unlocks).
export async function disableProtection(device: DeviceDocument & {_id: ObjectId}, method: ProtectionMethod, reactivateAfterMinutes: number | undefined): Promise<ProtectionState> {
    assertReactivatePreset(method, reactivateAfterMinutes)
    const now = new Date()
    const protection: ProtectionState = {
        active: false,
        disabledAt: now,
        disabledBy: method,
        reactivateAt: reactivateAfterMinutes ? new Date(now.getTime() + reactivateAfterMinutes * 60 * 1000) : null
    }
    const db = await collections()
    await db.devices.updateOne({_id: device._id}, {$set: {protection, updatedAt: now}})
    await recordEvent(device.familyId, device.childId, {type: "protection_disabled", deviceId: device._id, data: {method, reactivateAt: protection.reactivateAt?.toISOString() ?? null}})
    if (method === "pin") {
        await addNotification(device.familyId, {
            type: "protection_disabled_pin",
            title: "Device unblocked with PIN",
            message: `${device.name} was unblocked with the offline PIN. Protection resumes automatically in ${reactivateAfterMinutes} minutes.`,
            childId: device.childId,
            deviceId: device._id
        })
    }
    logger.info("Protection.disable", `Device ${device._id.toHexString()}`, method, reactivateAfterMinutes ? `Reactivate after ${reactivateAfterMinutes} minutes` : "Manual reactivation")
    return protection
}

// Resume protection on a device.
export async function enableProtection(device: DeviceDocument & {_id: ObjectId}, method: "auto" | "manual" | "parent"): Promise<ProtectionState> {
    const now = new Date()
    const protection: ProtectionState = {active: true, disabledAt: null, disabledBy: null, reactivateAt: null}
    const db = await collections()
    await db.devices.updateOne({_id: device._id}, {$set: {protection, updatedAt: now}})
    if (!device.protection.active) {
        await recordEvent(device.familyId, device.childId, {type: "protection_enabled", deviceId: device._id, data: {method}})
    }
    logger.info("Protection.enable", `Device ${device._id.toHexString()}`, method)
    return protection
}
