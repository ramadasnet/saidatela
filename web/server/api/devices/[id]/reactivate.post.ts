// Resume the protection of a device from the dashboard.
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {enqueueCommand} from "../../../domain/devices/commands"
import {enableProtection} from "../../../domain/devices/protection"
import {serializeDevice} from "../../../domain/devices/serialize"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const device = await requireFamilyDevice(event, family._id)
    const protection = await enableProtection(device, "parent")
    event.waitUntil(enqueueCommand(device, "reactivate"))
    return serializeDevice({...device, protection})
})
