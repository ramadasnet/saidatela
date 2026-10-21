// Load children and devices while enforcing that they belong to the parent's family.
import type {H3Event} from "h3"
import type {ChildDocument, DeviceDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {getChildInFamily, getDeviceInFamily} from "../../data/records"
import {routeId} from "../../utils/object-id"

// Load the child referenced by the `id` route parameter within a family.
export async function requireChild(event: H3Event, familyId: string, param = "id"): Promise<Doc<ChildDocument>> {
    const child = await getChildInFamily(routeId(event, param, "child"), familyId)
    if (!child) {
        throw createError({statusCode: 404, statusMessage: "Child not found"})
    }
    return child
}

// Load the device referenced by the `id` route parameter within a family.
export async function requireFamilyDevice(event: H3Event, familyId: string, param = "id"): Promise<Doc<DeviceDocument>> {
    const device = await getDeviceInFamily(routeId(event, param, "device"), familyId)
    if (!device) {
        throw createError({statusCode: 404, statusMessage: "Device not found"})
    }
    return device
}
