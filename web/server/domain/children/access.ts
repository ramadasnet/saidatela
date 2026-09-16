// Load children and devices while enforcing that they belong to the parent's family.
import type {H3Event} from "h3"
import type {ObjectId} from "mongodb"
import type {ChildDocument, DeviceDocument} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import {routeObjectId} from "../../utils/object-id"

// Load the child referenced by the `id` route parameter within a family.
export async function requireChild(event: H3Event, familyId: ObjectId, param = "id"): Promise<ChildDocument & {_id: ObjectId}> {
    const db = await collections()
    const child = await db.children.findOne({_id: routeObjectId(event, param, "child"), familyId})
    if (!child) {
        throw createError({statusCode: 404, statusMessage: "Child not found"})
    }
    return child as ChildDocument & {_id: ObjectId}
}

// Load the device referenced by the `id` route parameter within a family.
export async function requireFamilyDevice(event: H3Event, familyId: ObjectId, param = "id"): Promise<DeviceDocument & {_id: ObjectId}> {
    const db = await collections()
    const device = await db.devices.findOne({_id: routeObjectId(event, param, "device"), familyId})
    if (!device) {
        throw createError({statusCode: 404, statusMessage: "Device not found"})
    }
    return device as DeviceDocument & {_id: ObjectId}
}
