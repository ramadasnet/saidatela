// Track daily screen time per child across all of the child's devices.
import type {UsageDayDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {addExtraMinutes, clearExtraMinutes, compareAndSetUsageDay, getUsageDay, grantRequestMinutes, insertUsageDay, listUsageDays} from "../../data/records"
import {isUniqueViolation} from "../../data/sql"
import logger from "../../utils/logger"

export interface UsageTotals {
    date: string
    usedSeconds: number
    extraMinutes: number
    devices: Record<string, number>
    // Last time the day document changed (used seconds or granted extra time).
    updatedAt?: Date
}

// Sum the per-device counters of a usage day.
export function totalsOf(day: UsageDayDocument | null, date: string): UsageTotals {
    const devices = day?.devices ?? {}
    return {date, usedSeconds: Object.values(devices).reduce((sum, seconds) => sum + seconds, 0), extraMinutes: day?.extraMinutes ?? 0, devices, updatedAt: day?.updatedAt}
}

// Sanity clamp for a device's reported usage total. A buggy or compromised device must not be able
// to lock the child out everywhere: the report never goes below zero, never exceeds the seconds that
// have actually elapsed since local midnight, and never pushes the day total (all devices) past that
// same maximum. `usedByOtherDevices` is what the other devices of the child already recorded today.
export function clampUsageReport(reportedSeconds: number, elapsedSeconds: number, usedByOtherDevices: number): number {
    const elapsed = Number.isFinite(elapsedSeconds) ? Math.max(0, Math.floor(elapsedSeconds)) : 0
    const others = Number.isFinite(usedByOtherDevices) ? Math.max(0, Math.floor(usedByOtherDevices)) : 0
    const reported = Number.isFinite(reportedSeconds) ? Math.min(Math.max(0, Math.floor(reportedSeconds)), elapsed) : 0
    return Math.min(reported, Math.max(0, elapsed - others))
}

// Read the usage totals of a child for a local date.
export async function getUsage(childId: string, date: string): Promise<UsageTotals> {
    return totalsOf(await getUsageDay(childId, date), date)
}

// Read usage totals for a range of dates (dashboard history).
export async function getUsageRange(childId: string, fromDate: string, toDate: string): Promise<UsageDayDocument[]> {
    return listUsageDays(childId, fromDate, toDate)
}

// Next per-device counters after one device reports a total. The device keeps the max of its stored
// counter and the clamped report, then any excess of the day total over the elapsed seconds is taken
// from this device only. Callers must commit the result with a document-wide compare-and-set: applying
// this twice to the same snapshot (two overlapping heartbeats) would subtract the excess twice.
export function projectDeviceUsage(devices: Record<string, number>, deviceId: string, reportedSeconds: number, elapsedSeconds: number): Record<string, number> {
    const others = Object.entries(devices).reduce((sum, [id, seconds]) => sum + (id === deviceId ? 0 : seconds), 0)
    const bounded = clampUsageReport(reportedSeconds, elapsedSeconds, others)
    const next = {...devices, [deviceId]: Math.max(devices[deviceId] ?? 0, bounded)}
    const total = Object.values(next).reduce((sum, seconds) => sum + seconds, 0)
    const maxTotal = Number.isFinite(elapsedSeconds) ? Math.max(0, Math.floor(elapsedSeconds)) : 0
    if (total > maxTotal) {
        next[deviceId] = Math.max(0, (next[deviceId] ?? 0) - (total - maxTotal))
    }
    return next
}

// Record the running total reported by a device for the current family day. Devices report totals,
// so keep the maximum, but clamp the report to what is plausible (see clampUsageReport) so a buggy
// or compromised device cannot inflate the day total and lock the child out on every device.
// The write matches the row version that was read, so two overlapping heartbeats cannot each
// subtract the same excess.
export async function recordDeviceUsage(familyId: string, childId: string, deviceId: string, date: string, usedSeconds: number, elapsedSeconds: number): Promise<UsageTotals> {
    for (let attempt = 0; attempt < 5; attempt++) {
        const before = await getUsageDay(childId, date)
        const nextDevices = projectDeviceUsage(before?.devices ?? {}, deviceId, usedSeconds, elapsedSeconds)
        const now = new Date()
        if (!before) {
            try {
                const created: Doc<UsageDayDocument> = {_id: createId(), familyId, childId, date, devices: nextDevices, extraMinutes: 0, updatedAt: now}
                await insertUsageDay(created)
                return totalsOf(created, date)
            } catch (error: unknown) {
                if (isUniqueViolation(error)) {
                    continue
                }
                throw error
            }
        }
        const corrected = await compareAndSetUsageDay(childId, date, before.updatedAt, nextDevices, now)
        if (corrected) {
            return totalsOf(corrected, date)
        }
    }
    logger.warn("Usage.record", `Child ${childId}`, date, "Gave up correcting overlapping usage reports")
    return getUsage(childId, date)
}

// Add extra allowance to a day.
export async function addExtraTime(familyId: string, childId: string, date: string, minutes: number): Promise<UsageTotals> {
    const result = await addExtraMinutes(familyId, childId, date, minutes, new Date())
    logger.info("Usage.extraTime", `Child ${childId}`, date, `${minutes} minutes`)
    return totalsOf(result, date)
}

// Remove all extra allowance for a day, returning whether it changed.
export function clearExtraTime(familyId: string, childId: string, date: string): Promise<boolean> {
    return clearExtraMinutes(familyId, childId, date, new Date())
}

// Add a request's allowance exactly once. The conditional update and increment share one row.
export async function addTimeRequestExtraTime(familyId: string, childId: string, date: string, minutes: number, requestId: string): Promise<boolean> {
    const granted = await grantRequestMinutes(familyId, childId, date, minutes, requestId, new Date())
    return granted
}
