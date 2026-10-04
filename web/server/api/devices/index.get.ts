// List every device of the family (used by the map).
import {listDevicesByFamily} from "../../data/records"
import {requireAuth} from "../../domain/auth/session"
import {serializeDevice} from "../../domain/devices/serialize"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const devices = await listDevicesByFamily(family._id)
    return devices.map((device) => serializeDevice(device))
})
