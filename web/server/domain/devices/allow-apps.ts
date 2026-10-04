// Track the allow-all window. The device receives the real child rules plus the deadline.
// Clients lift app blocks, schedules and the store block only while that instant is still ahead,
// then enforce the cached rules again, including while offline. The Settings block is never lifted.
import type {ObjectId} from "mongodb"
import type {ChildConfig, DeviceDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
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
export async function settleAllowAllApps(device: DeviceDocument & {_id: ObjectId}, now: Date): Promise<Date | null> {
    const until = device.allowAllAppsUntil ?? null
    if (!until) {
        return null
    }
    if (until.getTime() > now.getTime()) {
        return until
    }
    const db = await collections()
    const result = await db.devices.updateOne({_id: device._id, allowAllAppsUntil: until}, {$unset: {allowAllAppsUntil: ""}, $set: {updatedAt: now}})
    if (result.matchedCount === 1) {
        device.updatedAt = now
        device.allowAllAppsUntil = null
        logger.info("Devices.allowApps", `Device ${device._id.toHexString()}`, "Allow-all window ended")
        return null
    }
    const fresh = await db.devices.findOne({_id: device._id}, {projection: {allowAllAppsUntil: 1}})
    const deadline = nextAllowAllDeadline(false, fresh?.allowAllAppsUntil ?? null, now)
    device.allowAllAppsUntil = deadline
    return deadline
}
