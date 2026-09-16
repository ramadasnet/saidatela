// Authenticate child app requests with the bearer device token.
import type {H3Event} from "h3"
import type {ObjectId} from "mongodb"
import type {ChildDocument, DeviceDocument, FamilyDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import {hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"

export interface DeviceContext {
    device: DeviceDocument & {_id: ObjectId}
    child: ChildDocument & {_id: ObjectId}
    family: FamilyDocument & {_id: ObjectId}
}

// Resolve the device, child and family for an authenticated device request. 401 means "unlinked".
export async function requireDevice(event: H3Event): Promise<DeviceContext> {
    const header = getHeader(event, "authorization") ?? ""
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : ""
    if (!token) {
        throw createError({statusCode: 401, statusMessage: "Device token required"})
    }
    const db = await collections()
    const device = (await db.devices.findOne({tokenHash: hashSecret(token), status: "active"})) as (DeviceDocument & {_id: ObjectId}) | null
    if (!device) {
        logger.warn("DeviceAuth", "Unknown or revoked device token")
        throw createError({statusCode: 401, statusMessage: "Device is not linked"})
    }
    const [child, family] = await Promise.all([db.children.findOne({_id: device.childId}), db.families.findOne({_id: device.familyId})])
    if (!child || !family) {
        logger.warn("DeviceAuth", `Device ${device._id.toHexString()}`, "Child or family no longer exists")
        throw createError({statusCode: 401, statusMessage: "Device is not linked"})
    }
    return {device, child: child as ChildDocument & {_id: ObjectId}, family: family as FamilyDocument & {_id: ObjectId}}
}
