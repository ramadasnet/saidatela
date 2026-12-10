// Track manual force-block overrides on a single device.
// A device stays blocked until the guardian unblocks it or until `forceBlockedUntil` (when the next planned schedule kicks in).
import type {DeviceDocument, Doc} from "~~/shared/types/domain"
import {getDevice, updateDevice} from "../../data/records"
import logger from "../../utils/logger"

// Whether a manual force-block is currently active on the device.
export function isForceBlockActive(device: Pick<DeviceDocument, "forceBlocked" | "forceBlockedUntil">, now = new Date()): boolean {
    if (!device.forceBlocked) {
        return false
    }
    return !device.forceBlockedUntil || device.forceBlockedUntil.getTime() > now.getTime()
}

// Lift an expired force-block whose planned schedule has started. Matches the stored expiry so a newer override is left untouched.
export async function settleForceBlock(device: Doc<DeviceDocument>, now: Date): Promise<{forceBlocked: boolean; forceBlockedUntil: Date | null}> {
    if (!device.forceBlocked) {
        return {forceBlocked: false, forceBlockedUntil: null}
    }
    const until = device.forceBlockedUntil ?? null
    if (!until || until.getTime() > now.getTime()) {
        return {forceBlocked: true, forceBlockedUntil: until}
    }
    const result = await updateDevice(device._id, {forceBlocked: false, forceBlockedUntil: null, updatedAt: now}, "AND force_blocked = 1 AND force_blocked_until = ?", [until.toISOString()])
    if (result.changes === 1) {
        device.forceBlocked = false
        device.forceBlockedUntil = null
        device.updatedAt = now
        logger.info("Devices.forceBlock", `Device ${device._id}`, "Manual block lifted at planned schedule")
        return {forceBlocked: false, forceBlockedUntil: null}
    }
    const fresh = await getDevice(device._id)
    if (!fresh || !isForceBlockActive(fresh, now)) {
        device.forceBlocked = false
        device.forceBlockedUntil = null
        return {forceBlocked: false, forceBlockedUntil: null}
    }
    device.forceBlocked = true
    device.forceBlockedUntil = fresh.forceBlockedUntil ?? null
    return {forceBlocked: true, forceBlockedUntil: device.forceBlockedUntil}
}

// Drop a manual block stored on a device the plan no longer covers (downgrade, promo expiry), so restoring
// the plan later does not silently re-apply an old block. The device enforces nothing meanwhile.
export async function clearUnentitledForceBlock(device: Doc<DeviceDocument>, now: Date): Promise<void> {
    if (!device.forceBlocked) {
        return
    }
    const result = await updateDevice(device._id, {forceBlocked: false, forceBlockedUntil: null, updatedAt: now}, "AND force_blocked = 1")
    device.forceBlocked = false
    device.forceBlockedUntil = null
    if (result.changes === 1) {
        device.updatedAt = now
        logger.info("Devices.forceBlock", `Device ${device._id}`, "Manual block cleared: device not covered by the plan")
    }
}
