// Recent dashboard notifications for the family.
import {requireAuth} from "../../domain/auth/session"
import {listFamilyNotifications} from "../../domain/notifications/notify"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    return listFamilyNotifications(family._id)
})
