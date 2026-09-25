// Track the allow-all window. The device receives the real child rules plus the deadline.
// Clients lift app blocks, schedules and the store block only while that instant is still ahead,
// then enforce the cached rules again, including while offline. The Settings block is never lifted.
import type {ObjectId} from "mongodb"
import type {DeviceDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import logger from "../../utils/logger"

// Stop advertising an allow-all window after it has ended. Clients already restored the cached rules at the deadline.
export async function settleAllowAllApps(device: DeviceDocument & {_id: ObjectId}, now: Date): Promise<Date | null> {
    const until = device.allowAllAppsUntil ?? null
    if (!until) {
        return null
    }
    if (until.getTime() > now.getTime()) {
        return until
    }
    const db = await collections()
    await db.devices.updateOne({_id: device._id}, {$unset: {allowAllAppsUntil: ""}, $set: {updatedAt: now}})
    device.updatedAt = now
    device.allowAllAppsUntil = null
    logger.info("Devices.allowApps", `Device ${device._id.toHexString()}`, "Allow-all window ended")
    return null
}
