// Temporarily lift app restrictions on one device until the end of the family day.
import type {ObjectId} from "mongodb"
import type {ChildConfig, DeviceDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import logger from "../../utils/logger"

// Drop block policies, schedules and system blocks while an allow-all window is still open.
// Daily limits and allowed hours stay on the config and keep being enforced.
export function configWithAppsAllowed<T extends ChildConfig>(config: T, allowAllAppsUntil: Date | null | undefined, now: Date): T {
    if (!allowAllAppsUntil || allowAllAppsUntil.getTime() <= now.getTime()) {
        return config
    }
    return {
        ...config,
        apps: config.apps.filter((entry) => entry.policy !== "block"),
        schedules: [],
        system: {settingsBlocked: false, storeBlocked: false}
    }
}

// Clear an expired allow-all window so the next state revision restores the normal rules.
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
