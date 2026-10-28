// Issue a fresh pairing code for a device that has not completed pairing.
import {requireAuth} from "../../../domain/auth/session"
import {requireFamilyDevice} from "../../../domain/children/access"
import {issueNewPairingCode} from "../../../domain/devices/manage"

export default defineEventHandler(async (event) => {
    const context = await requireAuth(event)
    const device = await requireFamilyDevice(event, context.family._id)
    return issueNewPairingCode(event, context, device)
})
