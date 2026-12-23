// Queue commands for devices and nudge them with a push message.
import type {DeviceCommand} from "~~/shared/types/api"
import type {DeviceCommandType, DeviceDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {acknowledgeCommand as acknowledgeCommandRow, cancelPendingCommands, deletePendingCommands, insertCommand, listActiveDevicesByChild, listPendingCommands} from "../../data/records"
import {isUniqueViolation} from "../../data/sql"
import logger from "../../utils/logger"
import {pushToDevice} from "./push"

// Store a command and push a hint to the device. The device fetches the authoritative state itself.
export async function enqueueCommand(device: Doc<DeviceDocument>, type: DeviceCommandType, payload: Record<string, unknown> = {}, timeRequestId?: string): Promise<void> {
    // A pending command of the same type is enough; avoid piling up duplicate locate/sync requests.
    if (type !== "extra_time") {
        await deletePendingCommands(device._id, type)
    }
    // Commands from an approved time request carry a per-device dedupe key, so retrying an approval
    // repairs delivery without ever enqueuing the same notification twice.
    const dedupeKey = timeRequestId ? `${device._id}:${timeRequestId}` : undefined
    try {
        await insertCommand({_id: createId(), familyId: device.familyId, deviceId: device._id, type, payload, timeRequestId, dedupeKey, createdAt: new Date()})
    } catch (error: unknown) {
        if (dedupeKey && isUniqueViolation(error)) {
            return
        }
        throw error
    }
    logger.info("Commands.enqueue", `Device ${device._id}`, type)
    await pushToDevice(device, {type, ...Object.fromEntries(Object.entries(payload).map(([key, value]) => [key, String(value)]))})
}

// Queue the same command for every active device of a child.
export async function enqueueForChild(childId: string, type: DeviceCommandType, payload: Record<string, unknown> = {}): Promise<void> {
    const devices = await listActiveDevicesByChild(childId)
    await Promise.all(devices.map((device) => enqueueCommand(device, type, payload)))
}

// Clear commands of this type from the active devices' pending queues.
export async function clearPendingForChild(childId: string, type: DeviceCommandType): Promise<void> {
    const devices = await listActiveDevicesByChild(childId)
    const now = new Date()
    await Promise.all(devices.map((device) => cancelPendingCommands(device._id, type, now)))
}

// Queue an approved request's notification at most once per active device.
export async function enqueueTimeRequestExtraTime(childId: string, minutes: number, requestId: string): Promise<void> {
    const devices = await listActiveDevicesByChild(childId)
    await Promise.all(devices.map((device) => enqueueCommand(device, "extra_time", {minutes}, requestId)))
}

// Pending commands for a device, serialized for the state payload.
export async function pendingCommands(deviceId: string): Promise<DeviceCommand[]> {
    const commands = await listPendingCommands(deviceId, 20)
    return commands.map((command) => ({id: command._id, type: command.type, payload: command.payload, createdAt: command.createdAt.toISOString()}))
}

// Mark a command as handled by the device.
export async function acknowledgeCommand(deviceId: string, commandId: string, result: string, error?: string): Promise<boolean> {
    const changes = await acknowledgeCommandRow(commandId, deviceId, result, error ?? null, new Date())
    if (!changes) {
        logger.warn("Commands.ack", `Device ${deviceId}`, `Ignoring acknowledgement for unknown command ${commandId}`)
        return false
    }
    if (error) {
        logger.warn("Commands.ack", `Device ${deviceId}`, `Command ${commandId}`, error)
    }
    return true
}
