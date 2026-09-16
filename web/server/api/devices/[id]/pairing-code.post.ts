// Issue a fresh pairing code for a device that has not completed pairing.
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {issuePairingCode} from "../../../domain/devices/pairing"
import {serializeDevice} from "../../../domain/devices/serialize"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const device = await requireFamilyDevice(event, family._id)
    if (device.status !== "pending") {
        throw createError({statusCode: 409, statusMessage: "This device is already paired"})
    }
    const pairing = await issuePairingCode(device._id)
    return serializeDevice(device, pairing)
})
