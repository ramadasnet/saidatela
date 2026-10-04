// Queue commands for devices and nudge them with a push message.
import type {ObjectId} from "mongodb"
import type {DeviceCommand} from "~~/shared/types/api"
import type {DeviceCommandType, DeviceDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import logger from "../../utils/logger"
import {pushToDevice} from "./push"

// Store a command and push a hint to the device. The device fetches the authoritative state itself.
export async function enqueueCommand(device: DeviceDocument & {_id: ObjectId}, type: DeviceCommandType, payload: Record<string, unknown> = {}, timeRequestId?: ObjectId): Promise<void> {
    const db = await collections()
    // A pending command of the same type is enough; avoid piling up duplicate locate/sync requests.
    if (type !== "extra_time") {
        await db.deviceCommands.deleteMany({deviceId: device._id, type, ackedAt: {$exists: false}})
    }
    // Commands from an approved time request carry a per-device dedupe key, so retrying an approval
    // repairs delivery without ever enqueuing the same notification twice.
    const dedupeKey = timeRequestId ? `${device._id.toHexString()}:${timeRequestId.toHexString()}` : undefined
    try {
        await db.deviceCommands.insertOne({familyId: device.familyId, deviceId: device._id, type, payload, timeRequestId, dedupeKey, createdAt: new Date()})
    } catch (error: unknown) {
        if (dedupeKey && error && typeof error === "object" && "code" in error && error.code === 11000) {
            return
        }
        throw error
    }
    logger.info("Commands.enqueue", `Device ${device._id.toHexString()}`, type)
    await pushToDevice(device, {type, ...Object.fromEntries(Object.entries(payload).map(([key, value]) => [key, String(value)]))})
}

// Queue the same command for every active device of a child.
export async function enqueueForChild(childId: ObjectId, type: DeviceCommandType, payload: Record<string, unknown> = {}): Promise<void> {
    const db = await collections()
    const devices = (await db.devices.find({childId, status: "active"}).toArray()) as (DeviceDocument & {_id: ObjectId})[]
    await Promise.all(devices.map((device) => enqueueCommand(device, type, payload)))
}

// Queue an approved request's notification at most once per active device.
export async function enqueueTimeRequestExtraTime(childId: ObjectId, minutes: number, requestId: ObjectId): Promise<void> {
    const db = await collections()
    const devices = (await db.devices.find({childId, status: "active"}).toArray()) as (DeviceDocument & {_id: ObjectId})[]
    await Promise.all(devices.map((device) => enqueueCommand(device, "extra_time", {minutes}, requestId)))
}

// Pending commands for a device, serialized for the state payload.
export async function pendingCommands(deviceId: ObjectId): Promise<DeviceCommand[]> {
    const db = await collections()
    const commands = await db.deviceCommands
        .find({deviceId, ackedAt: {$exists: false}})
        .sort({createdAt: 1})
        .limit(20)
        .toArray()
    return commands.map((command) => ({id: command._id!.toHexString(), type: command.type, payload: command.payload, createdAt: command.createdAt.toISOString()}))
}

// Mark a command as handled by the device.
export async function acknowledgeCommand(deviceId: ObjectId, commandId: ObjectId, result: string, error?: string): Promise<boolean> {
    const db = await collections()
    const update = await db.deviceCommands.updateOne({_id: commandId, deviceId}, {$set: {ackedAt: new Date(), result, ...(error ? {error} : {})}})
    if (error) {
        logger.warn("Commands.ack", `Device ${deviceId.toHexString()}`, `Command ${commandId.toHexString()}`, error)
    }
    return update.matchedCount > 0
}
