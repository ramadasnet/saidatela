// Per-app usage totals reported by devices. Each row is a running total for one app on one device and day.
import {addDays} from "~~/shared/time"
import type {DeviceDocument} from "~~/shared/types/domain"
import {listAppUsage, upsertAppUsage} from "../../data/records"
import logger from "../../utils/logger"

export interface AppUsageReport {
    appId: string
    usedSeconds: number
}

export interface AppUsageDay {
    date: string
    usedSeconds: number
}

// Android tags its cached totals with their child. Older clients on other platforms do not send a tag.
export function appUsageMatchesChild(device: Pick<DeviceDocument, "platform" | "childId">, reportedChildId?: string): boolean {
    return reportedChildId === undefined ? device.platform !== "android" : reportedChildId === device.childId
}

// Fill every date in the range, summing rows that share a day (several devices, or several app ids).
export function sumAppUsage(rows: {date: string; usedSeconds: number}[], from: string, to: string): AppUsageDay[] {
    const byDate = new Map<string, number>()
    for (const row of rows) {
        byDate.set(row.date, (byDate.get(row.date) ?? 0) + row.usedSeconds)
    }
    const result: AppUsageDay[] = []
    for (let date = from; date <= to; date = addDays(date, 1)) {
        result.push({date, usedSeconds: byDate.get(date) ?? 0})
    }
    return result
}

// Keep the maximum reported total for each app, matching the screen-time counter.
export async function recordAppUsage(familyId: string, childId: string, deviceId: string, date: string, apps: AppUsageReport[]): Promise<void> {
    if (apps.length === 0) {
        return
    }
    await upsertAppUsage(familyId, childId, deviceId, date, apps, new Date())
    logger.debug("Usage.app", `Device ${deviceId}`, date, `${apps.length} apps`)
}

// Usage of the given app ids for a child between two local dates, inclusive.
export async function getAppUsage(childId: string, appIds: string[], from: string, to: string): Promise<AppUsageDay[]> {
    if (appIds.length === 0) {
        return sumAppUsage([], from, to)
    }
    return sumAppUsage(await listAppUsage(childId, appIds, from, to), from, to)
}
