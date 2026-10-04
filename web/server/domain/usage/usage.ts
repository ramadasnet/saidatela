// Track daily screen time per child across all of the child's devices.
import type {ObjectId} from "mongodb"
import type {UsageDayDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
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
export async function getUsage(childId: ObjectId, date: string): Promise<UsageTotals> {
    const db = await collections()
    return totalsOf(await db.usageDays.findOne({childId, date}), date)
}

// Read usage totals for a range of dates (dashboard history).
export async function getUsageRange(childId: ObjectId, fromDate: string, toDate: string): Promise<UsageDayDocument[]> {
    const db = await collections()
    return db.usageDays
        .find({childId, date: {$gte: fromDate, $lte: toDate}})
        .sort({date: 1})
        .toArray()
}

// Record the running total reported by a device for the current family day. Devices report totals,
// so keep the maximum, but clamp the report to what is plausible (see clampUsageReport) so a buggy
// or compromised device cannot inflate the day total and lock the child out on every device.
export async function recordDeviceUsage(familyId: ObjectId, childId: ObjectId, deviceId: ObjectId, date: string, usedSeconds: number, elapsedSeconds: number): Promise<UsageTotals> {
    const db = await collections()
    const deviceIdHex = deviceId.toHexString()
    const key = `devices.${deviceIdHex}`
    const now = new Date()
    const before = await db.usageDays.findOne({childId, date})
    const usedByOthers = Math.max(0, totalsOf(before, date).usedSeconds - (before?.devices?.[deviceIdHex] ?? 0))
    const bounded = clampUsageReport(usedSeconds, elapsedSeconds, usedByOthers)
    const result = await db.usageDays.findOneAndUpdate({childId, date}, {$max: {[key]: bounded}, $set: {updatedAt: now}, $setOnInsert: {familyId, childId, date, extraMinutes: 0}}, {upsert: true, returnDocument: "after"})
    const total = totalsOf(result, date)
    // Two devices reporting at the same time can still push the sum past the plausible maximum:
    // subtract the excess from this device's own counter with a compare-and-set so a legitimate
    // concurrent raise is not lost.
    const maxTotal = Math.max(0, Math.floor(elapsedSeconds))
    const current = result?.devices?.[deviceIdHex] ?? 0
    const target = Math.max(0, current - (total.usedSeconds - maxTotal))
    if (total.usedSeconds > maxTotal && target < current) {
        const corrected = await db.usageDays.findOneAndUpdate({childId, date, [key]: current}, {$set: {[key]: target, updatedAt: new Date()}}, {returnDocument: "after"})
        if (corrected) {
            return totalsOf(corrected, date)
        }
    }
    return total
}

// Add extra allowance to a day.
export async function addExtraTime(familyId: ObjectId, childId: ObjectId, date: string, minutes: number): Promise<UsageTotals> {
    const db = await collections()
    const result = await db.usageDays.findOneAndUpdate({childId, date}, {$inc: {extraMinutes: minutes}, $set: {updatedAt: new Date()}, $setOnInsert: {familyId, childId, date, devices: {}}}, {upsert: true, returnDocument: "after"})
    logger.info("Usage.extraTime", `Child ${childId.toHexString()}`, date, `${minutes} minutes`)
    return totalsOf(result, date)
}

// Add a request's allowance exactly once. The conditional update and increment share one document,
// which works on Mongo-compatible backends without a multi-document transaction.
export async function addTimeRequestExtraTime(familyId: ObjectId, childId: ObjectId, date: string, minutes: number, requestId: ObjectId): Promise<boolean> {
    const db = await collections()
    const grantKey = `extraTimeRequestIds.${requestId.toHexString()}`
    try {
        const result = await db.usageDays.updateOne({childId, date, [grantKey]: {$exists: false}}, {$inc: {extraMinutes: minutes}, $set: {[grantKey]: true, updatedAt: new Date()}, $setOnInsert: {familyId, childId, date, devices: {}}}, {upsert: true})
        return result.modifiedCount > 0 || result.upsertedCount > 0
    } catch (error: unknown) {
        // A concurrent first grant can race on the child/date unique index. Its conditional retry
        // observes the stored request id and therefore cannot increment a second time.
        if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) {
            throw error
        }
        const retry = await db.usageDays.updateOne({childId, date, [grantKey]: {$exists: false}}, {$inc: {extraMinutes: minutes}, $set: {[grantKey]: true, updatedAt: new Date()}})
        return retry.modifiedCount > 0
    }
}
