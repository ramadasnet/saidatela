// Delete a child together with its devices, usage, commands, events, requests and notifications.
import {requireAuth} from "../../../domain/auth/session"
import {requireChild} from "../../../domain/children/access"
import {deleteChildRecords} from "../../../domain/children/remove"
import logger from "../../../utils/logger"

export default defineEventHandler(async (event) => {
    const {family, user} = await requireAuth(event)
    const child = await requireChild(event, family._id)
    const removedDevices = await deleteChildRecords(child._id)
    logger.info("Children.delete", `Child ${child._id.toHexString()}`, `User ${user._id.toHexString()}`, `${removedDevices} devices removed`)
    return {ok: true}
})
