// Per-app usage totals reported by devices. Each row is a running total for one app on one device and day.
import type {ObjectId} from "mongodb"
import {addDays} from "~~/shared/time"
import {collections} from "../../data/collections"
import logger from "../../utils/logger"

export interface AppUsageReport {
    appId: string
    usedSeconds: number
}

export interface AppUsageDay {
    date: string
    usedSeconds: number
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
export async function recordAppUsage(familyId: ObjectId, childId: ObjectId, deviceId: ObjectId, date: string, apps: AppUsageReport[]): Promise<void> {
    if (apps.length === 0) {
        return
    }
    const db = await collections()
    const now = new Date()
    await Promise.all(
        apps.map(async (app) => {
            const usedSeconds = Math.max(0, Math.floor(app.usedSeconds))
            const filter = {childId, deviceId, date, appId: app.appId}
            try {
                await db.appUsage.updateOne(filter, {$max: {usedSeconds}, $set: {updatedAt: now}, $setOnInsert: {familyId, childId, deviceId, date, appId: app.appId}}, {upsert: true})
            } catch (error: unknown) {
                if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) {
                    throw error
                }
                await db.appUsage.updateOne(filter, {$max: {usedSeconds}, $set: {updatedAt: now}})
            }
        })
    )
    logger.debug("Usage.app", `Device ${deviceId.toHexString()}`, date, `${apps.length} apps`)
}

// Usage of the given app ids for a child between two local dates, inclusive.
export async function getAppUsage(childId: ObjectId, appIds: string[], from: string, to: string): Promise<AppUsageDay[]> {
    if (appIds.length === 0) {
        return sumAppUsage([], from, to)
    }
    const db = await collections()
    const rows = await db.appUsage
        .find({childId, appId: {$in: appIds}, date: {$gte: from, $lte: to}})
        .project<{date: string; usedSeconds: number}>({date: 1, usedSeconds: 1})
        .toArray()
    return sumAppUsage(rows, from, to)
}
