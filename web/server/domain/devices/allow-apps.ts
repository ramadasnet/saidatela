// Track the allow-all window. The device receives the real child rules plus the deadline.
// Clients lift app blocks, schedules and the store block only while that instant is still ahead,
// then enforce the cached rules again, including while offline. The Settings block is never lifted.
import type {ChildConfig, DeviceDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {getDevice, updateDevice} from "../../data/records"
import logger from "../../utils/logger"

// The device always stores the real child rules. Allow-all is a separate deadline, so Settings stays blocked.
export function deviceConfigForState<T extends ChildConfig>(config: T): T {
    return config
}

// Deadline to advertise after a clear attempt. A lost race keeps a newer deadline that is still ahead.
export function nextAllowAllDeadline(cleared: boolean, freshUntil: Date | null | undefined, now: Date): Date | null {
    if (cleared) {
        return null
    }
    if (freshUntil && freshUntil.getTime() > now.getTime()) {
        return freshUntil
    }
    return null
}

// Stop advertising an allow-all window after it has ended. Clients already restored the cached rules at the deadline.
// The clear matches the expired instant, so a newer deadline written after this read is left in place.
export async function settleAllowAllApps(device: Doc<DeviceDocument>, now: Date): Promise<Date | null> {
    const until = device.allowAllAppsUntil ?? null
    if (!until) {
        return null
    }
    if (until.getTime() > now.getTime()) {
        return until
    }
    const result = await updateDevice(device._id, {allowAllAppsUntil: null, updatedAt: now}, "AND allow_all_apps_until = ?", [until.toISOString()])
    if (result.changes === 1) {
        device.updatedAt = now
        device.allowAllAppsUntil = null
        logger.info("Devices.allowApps", `Device ${device._id}`, "Allow-all window ended")
        return null
    }
    const fresh = await getDevice(device._id)
    const deadline = nextAllowAllDeadline(false, fresh?.allowAllAppsUntil ?? null, now)
    device.allowAllAppsUntil = deadline
    return deadline
}
