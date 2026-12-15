// Build the device state payload described in docs/device-api.md.
import type {DeviceState} from "~~/shared/types/api"
import {effectiveDay, remainingSeconds} from "~~/shared/screen-time"
import {localDate} from "~~/shared/time"
import {weekdays, type ChildConfig, type ChildDocument, type DeviceDocument, type FamilyDocument, type ProtectionState} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {disableHoliday} from "../../data/records"
import {expireHoliday} from "../children/config"
import {isDeviceEntitled, locationSchedulesForDevice, schedulesForPlan, planLimits} from "../family/entitlement"
import {getUsage} from "../usage/usage"
import {deviceConfigForState, settleAllowAllApps} from "./allow-apps"
import {clearUnentitledForceBlock, settleForceBlock} from "./force-block"
import {getBonusStatus} from "../children/bonuses"
import {pendingCommands} from "./commands"
import {guardianCodeParams} from "./guardian-code"
import {enableProtection} from "./protection"
import {serializeProtection} from "./serialize"
import {getSettings} from "../../utils/settings"

// Configuration that restricts nothing, sent to devices the family's plan does not cover.
const unrestrictedConfig: ChildConfig = {
    privacyMode: false,
    dailyLimitMinutes: Object.fromEntries(weekdays.map((day) => [day, null])) as ChildConfig["dailyLimitMinutes"],
    windows: Object.fromEntries(weekdays.map((day) => [day, null])) as ChildConfig["windows"],
    holiday: null,
    apps: [],
    system: {settingsBlocked: false, storeBlocked: false},
    nextDns: null,
    schedules: [],
    locationSchedules: [],
    bonuses: null
}

// Return the child's configuration, switching holiday mode off when it expired.
export async function currentChildConfig(child: Doc<ChildDocument>, today: string) {
    const {config, changed} = expireHoliday(child.config, today)
    if (changed) {
        await disableHoliday(child._id, new Date())
    }
    return config
}

// Protection paused with an auto reactivation time becomes active again once that time has passed,
// even if the device never reported it (for example because it was offline).
export async function settleProtection(device: Doc<DeviceDocument>, now: Date): Promise<ProtectionState> {
    const protection = device.protection
    if (!protection.active && protection.reactivateAt && protection.reactivateAt.getTime() <= now.getTime()) {
        return enableProtection(device, "auto")
    }
    return protection
}

// Revision covering everything a client must react to. The effective config also depends on the
// family's plan (custom schedules are filtered), so a plan change has to move the revision even
// when the child and device documents did not.
export function deviceStateRevision(childUpdatedAt: Date, deviceUpdatedAt: Date, familyUpdatedAt: Date, usageUpdatedAt: Date | undefined, commandCreatedAt: string[]): Date {
    const commandRevision = commandCreatedAt.reduce((max, createdAt) => Math.max(max, Date.parse(createdAt) || 0), 0)
    return new Date(Math.max(childUpdatedAt.getTime(), deviceUpdatedAt.getTime(), familyUpdatedAt.getTime(), usageUpdatedAt?.getTime() ?? 0, commandRevision))
}

// Assemble the complete state for a device.
export async function buildDeviceState(device: Doc<DeviceDocument>, child: Doc<ChildDocument>, family: Doc<FamilyDocument>): Promise<DeviceState> {
    const now = new Date()
    const today = localDate(now, family.timezone)
    const protection = await settleProtection(device, now)
    const allowAllAppsUntil = await settleAllowAllApps(device, now)
    const entitled = await isDeviceEntitled(family, device._id)
    if (!entitled) {
        await clearUnentitledForceBlock(device, now)
    }
    const forceBlock = await settleForceBlock(device, now)
    const config = deviceConfigForState(entitled ? await currentChildConfig(child, today) : unrestrictedConfig)
    const day = effectiveDay(config, today)
    const [usage, commands, bonuses] = await Promise.all([getUsage(child._id, today), pendingCommands(device._id), getBonusStatus(child._id, config, today)])
    // The revision must change for everything the client has to react to: child and device
    // configuration and protection (updatedAt), allowance changes of the usage day (extra time or
    // time used by a sibling device) and newly enqueued commands.
    const revision = deviceStateRevision(
        child.updatedAt,
        device.updatedAt,
        family.updatedAt,
        usage.updatedAt,
        commands.map((command) => command.createdAt)
    )
    return {
        revision: revision.toISOString(),
        serverTime: now.toISOString(),
        timezone: family.timezone,
        device: {id: device._id, name: device.name, platform: device.platform, childId: child._id, childName: child.name},
        protection: serializeProtection(protection),
        restricted: entitled,
        allowance: {
            date: today,
            dailyLimitSeconds: day.dailyLimitMinutes === null ? null : day.dailyLimitMinutes * 60,
            extraSeconds: usage.extraMinutes * 60,
            usedSeconds: usage.usedSeconds,
            remainingSeconds: remainingSeconds(day.dailyLimitMinutes, usage.extraMinutes, usage.usedSeconds),
            holiday: day.holiday
        },
        window: day.window,
        // Enforce the plan on read: a plan without custom schedules never ships stored schedules,
        // even when a downgrade has not been pruned yet (for example when a webhook was missed).
        config: {
            ...config,
            privacyMode: child.config.privacyMode,
            autoLocation: planLimits(family).autoLocation && !child.config.privacyMode,
            schedules: schedulesForPlan(family, config.schedules),
            locationSchedules: locationSchedulesForDevice(family, device.platform, config.locationSchedules),
            bonuses: config.bonuses && {...config.bonuses, timeRequests: config.bonuses.timeRequests !== false},
            extraTimePresets: getSettings().screenTime.extraTimePresets,
            appUsedAfterSeconds: getSettings().devices.timeline.appUsedAfterSeconds
        },
        commands,
        allowAllAppsUntil: allowAllAppsUntil ? allowAllAppsUntil.toISOString() : null,
        forceBlocked: entitled && forceBlock.forceBlocked,
        forceBlockedUntil: entitled && forceBlock.forceBlocked && forceBlock.forceBlockedUntil ? forceBlock.forceBlockedUntil.toISOString() : null,
        guardianCode: guardianCodeParams(device.tokenHash),
        bonuses
    }
}
