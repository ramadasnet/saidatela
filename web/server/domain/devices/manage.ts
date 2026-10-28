// Device lifecycle and parent actions shared by the parent API routes and the MCP tools.
import type {H3Event} from "h3"
import type {DeviceSummary} from "~~/shared/types/api"
import type {ChildDocument, DeviceDocument, Platform} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {deleteUnusedDeactivationCodes, getChildInFamily, insertDeactivationCode, insertDevice, listDevicesByFamily, updateDevice} from "../../data/records"
import {generateShortCode, hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {enforceRateLimit} from "../../utils/rate-limit"
import {getSettings} from "../../utils/settings"
import type {AuthContext} from "../auth/session"
import {deleteDeviceRecords} from "../children/remove"
import {recordEvent} from "../events/record"
import {assertCanAddDevice, enforceDeviceLimit, isDeviceEntitled} from "../family/entitlement"
import {enqueueCommand} from "./commands"
import {issuePairingCode} from "./pairing"
import {enableProtection} from "./protection"
import {pushToDevice} from "./push"
import {serializeDevice} from "./serialize"

// Every device of the family, serialized (used by the map and the tools).
export async function listFamilyDevices(context: AuthContext): Promise<DeviceSummary[]> {
    const devices = await listDevicesByFamily(context.family._id)
    return devices.map((device) => serializeDevice(device))
}

// Register a device for a child and return it with a fresh pairing code and QR.
export async function registerDevice(context: AuthContext, child: Doc<ChildDocument>, input: {name: string; platform: Platform}): Promise<DeviceSummary> {
    const {family, user} = context
    await assertCanAddDevice(family, child._id)
    const now = new Date()
    const device: Doc<DeviceDocument> = {
        _id: createId(),
        familyId: family._id,
        childId: child._id,
        name: input.name,
        platform: input.platform,
        status: "pending",
        protection: {active: true, disabledAt: null, disabledBy: null, reactivateAt: null},
        pinConfigured: false,
        apps: [],
        createdAt: now,
        updatedAt: now
    }
    await insertDevice(device)
    // The pre-check cannot see concurrent creates: re-check after the insert and roll back the
    // excess so the plan limit holds even under a race.
    await enforceDeviceLimit(family, child._id, device._id)
    const pairing = await issuePairingCode(device._id)
    logger.info("Devices.create", `Device ${device._id}`, `Child ${child._id}`, `User ${user._id}`, input.platform)
    return serializeDevice(device, pairing)
}

// Rename a device or move it to another child of the family.
export async function updateDeviceDetails(event: H3Event, context: AuthContext, device: Doc<DeviceDocument>, input: {name?: string; childId?: string}): Promise<DeviceSummary> {
    const {family, user} = context
    const update: {name?: string; childId?: string; updatedAt: Date} = {updatedAt: new Date()}
    if (input.name) {
        update.name = input.name
    }
    if (input.childId && input.childId !== device.childId) {
        const child = await getChildInFamily(input.childId, family._id)
        if (!child) {
            throw createError({statusCode: 404, statusMessage: "Child not found"})
        }
        await assertCanAddDevice(family, input.childId)
        update.childId = input.childId
    }
    await updateDevice(device._id, update)
    logger.info("Devices.update", `Device ${device._id}`, `User ${user._id}`, Object.keys(update).join(", "))
    const updated = {...device, ...update} as typeof device
    if (device.status === "active") {
        event.waitUntil(enqueueCommand(updated, "sync"))
    }
    return serializeDevice(updated)
}

// Unlink and delete a device. The app notices on its next request (401) and removes its protections.
export async function removeDevice(event: H3Event, context: AuthContext, device: Doc<DeviceDocument>): Promise<void> {
    const {family, user} = context
    await deleteDeviceRecords(device._id)
    if (device.status === "active") {
        await recordEvent(family._id, device.childId, {type: "device_removed", deviceId: device._id, data: {name: device.name, by: user.displayName || user.email}})
        // Wake the app so it discovers the 401 quickly.
        event.waitUntil(pushToDevice(device, {type: "sync"}))
    }
    logger.info("Devices.delete", `Device ${device._id}`, `User ${user._id}`)
}

// Issue a fresh pairing code for a device that has not completed pairing.
export async function issueNewPairingCode(event: H3Event, context: AuthContext, device: Doc<DeviceDocument>): Promise<DeviceSummary> {
    // One time codes are short secrets: throttle their generation per user and per device.
    enforceRateLimit(event, getSettings().rateLimit.codeIssue, "codeIssue", [`user:${context.user._id}`, `device:${device._id}`])
    if (device.status !== "pending") {
        throw createError({statusCode: 409, statusMessage: "This device is already paired"})
    }
    const pairing = await issuePairingCode(device._id)
    return serializeDevice(device, pairing)
}

// Ask a device to report its current location.
export async function requestDeviceLocation(context: AuthContext, device: Doc<DeviceDocument>): Promise<DeviceSummary> {
    if (device.status !== "active") {
        throw createError({statusCode: 409, statusMessage: "This device has not been paired yet"})
    }
    if (!(await isDeviceEntitled(context.family, device._id))) {
        throw createError({statusCode: 403, statusMessage: "This device is not covered by your plan. Upgrade to use it again."})
    }
    const now = new Date()
    await updateDevice(device._id, {locationRequestedAt: now})
    await enqueueCommand(device, "locate")
    return serializeDevice({...device, locationRequestedAt: now})
}

// Generate a one time code that pauses the protection of a device from the child app.
export async function createDeactivationCode(event: H3Event, context: AuthContext, device: Doc<DeviceDocument>): Promise<{code: string; expiresAt: string}> {
    const {family, user} = context
    // One time codes are short secrets: throttle their generation per user and per device.
    enforceRateLimit(event, getSettings().rateLimit.codeIssue, "codeIssue", [`user:${user._id}`, `device:${device._id}`])
    if (device.status !== "active") {
        throw createError({statusCode: 409, statusMessage: "This device has not been paired yet"})
    }
    const code = generateShortCode()
    const now = new Date()
    const expiresAt = new Date(now.getTime() + getSettings().devices.deactivationCodeMinutes * 60 * 1000)
    await deleteUnusedDeactivationCodes(device._id)
    await insertDeactivationCode({_id: createId(), familyId: family._id, deviceId: device._id, codeHash: hashSecret(code), createdByUserId: user._id, createdAt: now, expiresAt})
    logger.info("Devices.deactivationCode", `Device ${device._id}`, `User ${user._id}`)
    return {code, expiresAt: expiresAt.toISOString()}
}

// Resume the protection of a device.
export async function reactivateDevice(event: H3Event, context: AuthContext, device: Doc<DeviceDocument>): Promise<DeviceSummary> {
    const protection = await enableProtection(device, "parent")
    event.waitUntil(enqueueCommand(device, "reactivate"))
    return serializeDevice({...device, protection})
}
