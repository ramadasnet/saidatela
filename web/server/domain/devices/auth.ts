// Authenticate child app requests with the bearer device token.
import type {H3Event} from "h3"
import type {ChildDocument, DeviceDocument, FamilyDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {getActiveDeviceByTokenHash, getChild, getFamily} from "../../data/records"
import {hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"

export interface DeviceContext {
    device: Doc<DeviceDocument>
    child: Doc<ChildDocument>
    family: Doc<FamilyDocument>
}

// Resolve the device, child and family for an authenticated device request. 401 means "unlinked".
export async function requireDevice(event: H3Event): Promise<DeviceContext> {
    const header = getHeader(event, "authorization") ?? ""
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : ""
    if (!token) {
        throw createError({statusCode: 401, statusMessage: "Device token required"})
    }
    const device = await getActiveDeviceByTokenHash(hashSecret(token))
    if (!device) {
        logger.warn("DeviceAuth", "Unknown or revoked device token")
        throw createError({statusCode: 401, statusMessage: "Device is not linked"})
    }
    const [child, family] = await Promise.all([getChild(device.childId), getFamily(device.familyId)])
    if (!child || !family) {
        logger.warn("DeviceAuth", `Device ${device._id}`, "Child or family no longer exists")
        throw createError({statusCode: 401, statusMessage: "Device is not linked"})
    }
    return {device, child, family}
}
