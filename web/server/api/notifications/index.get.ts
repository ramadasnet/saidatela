// Recent dashboard notifications for the family.
import type {DashboardNotification} from "~~/shared/types/api"
import {listNotifications} from "../../data/records"
import {requireAuth} from "../../domain/auth/session"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const notifications = await listNotifications(family._id, 50)
    const result: DashboardNotification[] = notifications.map((notification) => ({
        id: notification._id,
        type: notification.type,
        title: notification.title,
        message: notification.message,
        childId: notification.childId,
        deviceId: notification.deviceId,
        createdAt: notification.createdAt.toISOString(),
        readAt: notification.readAt?.toISOString()
    }))
    return result
})
