// Return one device including its installed apps.
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {serializeDevice} from "../../../domain/devices/serialize"
import {isDeviceEntitled} from "../../../domain/family/entitlement"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const device = await requireFamilyDevice(event, family._id)
    return {...serializeDevice(device, undefined, new Date(), await isDeviceEntitled(family, device._id)), apps: device.apps ?? []}
})
