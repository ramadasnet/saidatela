// Device lifecycle and parent actions shared by the parent API routes and the MCP tools.
import type {H3Event} from "h3"
import {nextPlannedScheduleStart} from "~~/shared/screen-time"
import {localDate} from "~~/shared/time"
import type {DeviceSummary} from "~~/shared/types/api"
import type {ChildDocument, DeviceDocument, Platform} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {getChildInFamily, insertDevice, listChildIds, listDevicesByFamily, updateDevice} from "../../data/records"
import logger from "../../utils/logger"
import {enforceRateLimit} from "../../utils/rate-limit"
import {getSettings} from "../../utils/settings"
import type {AuthContext} from "../auth/session"
import {deleteDeviceRecords} from "../children/remove"
import {recordEvent} from "../events/record"
import {assertCanAddDevice, enforceDeviceLimit, isDeviceEntitled, planLimits, rankEntitledDevices, schedulesForPlan} from "../family/entitlement"
import {currentChildConfig} from "./state"
import {enqueueCommand} from "./commands"
import {currentGuardianCode} from "./guardian-code"
import {issuePairingCode} from "./pairing"
import {enableProtection} from "./protection"
import {pushToDevice} from "./push"
import {serializeDevice, serializeProtection} from "./serialize"
import {localizedError} from "../../utils/i18n"

// Every device of the family, serialized (used by the map and the tools).
export async function listFamilyDevices(context: AuthContext): Promise<DeviceSummary[]> {
    const {family} = context
    const [devices, childIds] = await Promise.all([listDevicesByFamily(family._id), listChildIds(family._id)])
    const limits = planLimits(family)
    const active = devices.filter((device) => device.status === "active").map((device) => ({id: device._id, childId: device.childId}))
    const entitled = rankEntitledDevices(limits.devicesPerChild, childIds.slice(0, limits.children), active)
    const now = new Date()
    return devices.map((device) => serializeDevice(device, undefined, now, entitled.has(device._id)))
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
            throw localizedError(404, "server.errors.childNotFound")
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
    return serializeDevice(updated, undefined, new Date(), await isDeviceEntitled(family, device._id))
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
        throw localizedError(409, "server.errors.deviceAlreadyPaired")
    }
    const pairing = await issuePairingCode(device._id)
    return serializeDevice(device, pairing)
}

// Ask a device to report its current location.
export async function requestDeviceLocation(context: AuthContext, device: Doc<DeviceDocument>): Promise<DeviceSummary> {
    if (device.status !== "active") {
        throw localizedError(409, "server.errors.deviceNotPaired")
    }
    if (!(await isDeviceEntitled(context.family, device._id))) {
        throw localizedError(403, "server.errors.deviceNotCovered")
    }
    const now = new Date()
    await updateDevice(device._id, {locationRequestedAt: now})
    await enqueueCommand(device, "locate")
    return serializeDevice({...device, locationRequestedAt: now})
}

// Show the current guardian code of a device. Devices verify it offline, so nothing is stored here.
export function createUnlockCode(event: H3Event, context: AuthContext, device: Doc<DeviceDocument>): {code: string; expiresAt: string} {
    // Guardian codes are short secrets: throttle how often they are shown per user and per device.
    enforceRateLimit(event, getSettings().rateLimit.codeIssue, "codeIssue", [`user:${context.user._id}`, `device:${device._id}`])
    if (device.status !== "active" || !device.tokenHash) {
        throw localizedError(409, "server.errors.deviceNotPaired")
    }
    logger.info("Devices.unlockCode", `Device ${device._id}`, `User ${context.user._id}`)
    return currentGuardianCode(device.tokenHash)
}

// Resume the protection of a device.
export async function reactivateDevice(event: H3Event, context: AuthContext, device: Doc<DeviceDocument>): Promise<DeviceSummary> {
    const protection = await enableProtection(device, "parent")
    event.waitUntil(enqueueCommand(device, "reactivate"))
    return serializeDevice({...device, protection}, undefined, new Date(), await isDeviceEntitled(context.family, device._id))
}

// Manually force-block or unblock one active device. A force-block lifts automatically when the next planned schedule kicks in.
export async function setDeviceForceBlock(event: H3Event, context: AuthContext, device: Doc<DeviceDocument>, blocked: boolean, now = new Date()): Promise<DeviceSummary> {
    if (device.status !== "active") {
        throw localizedError(409, "server.errors.deviceNotPaired")
    }
    const {family, user} = context
    const entitled = await isDeviceEntitled(family, device._id)
    if (blocked && !entitled) {
        throw localizedError(403, "server.errors.deviceNotCovered")
    }
    let forceBlockedUntil: Date | null = null
    if (blocked) {
        const child = await getChildInFamily(device.childId, family._id)
        if (child) {
            const today = localDate(now, family.timezone)
            const config = await currentChildConfig(child, today)
            forceBlockedUntil = nextPlannedScheduleStart({...config, schedules: schedulesForPlan(family, config.schedules)}, now, family.timezone)
        }
    }
    // A paused device enforces nothing (precedence step 1), so blocking it resumes protection first.
    let protection = device.protection
    const resume = blocked && !serializeProtection(device.protection, now).active
    if (resume) {
        protection = await enableProtection(device, "parent")
    }
    const patch = blocked ? {forceBlocked: true, forceBlockedUntil, allowAllAppsUntil: null, updatedAt: now} : {forceBlocked: false, forceBlockedUntil: null, updatedAt: now}
    await updateDevice(device._id, patch)
    const updated: Doc<DeviceDocument> = {...device, ...patch, protection}
    event.waitUntil(enqueueCommand(updated, resume ? "reactivate" : "sync"))
    logger.info("Devices.forceBlock", `Device ${device._id}`, `User ${user._id}`, blocked ? `blocked${forceBlockedUntil ? ` until ${forceBlockedUntil.toISOString()}` : ""}` : "unblocked")
    return serializeDevice(updated, undefined, now, entitled)
}
