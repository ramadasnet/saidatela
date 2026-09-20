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
}

// Sum the per-device counters of a usage day.
export function totalsOf(day: UsageDayDocument | null, date: string): UsageTotals {
    const devices = day?.devices ?? {}
    return {date, usedSeconds: Object.values(devices).reduce((sum, seconds) => sum + seconds, 0), extraMinutes: day?.extraMinutes ?? 0, devices}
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

// Record the running total reported by a device. Devices report totals, so keep the maximum.
export async function recordDeviceUsage(familyId: ObjectId, childId: ObjectId, deviceId: ObjectId, date: string, usedSeconds: number): Promise<UsageTotals> {
    const db = await collections()
    const key = `devices.${deviceId.toHexString()}`
    const now = new Date()
    const result = await db.usageDays.findOneAndUpdate({childId, date}, {$max: {[key]: Math.max(0, Math.floor(usedSeconds))}, $set: {updatedAt: now}, $setOnInsert: {familyId, childId, date, extraMinutes: 0}}, {upsert: true, returnDocument: "after"})
    return totalsOf(result, date)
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
