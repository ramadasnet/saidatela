// Recent dashboard notifications for the family.
import type {DashboardNotification} from "~~/shared/types/api"
import {collections} from "../../data/collections"
import {requireAuth} from "../../domain/auth/session"

export default defineEventHandler(async (event) => {
    const {family} = await requireAuth(event)
    const db = await collections()
    const notifications = await db.notifications.find({familyId: family._id}).sort({createdAt: -1}).limit(50).toArray()
    const result: DashboardNotification[] = notifications.map((notification) => ({
        id: notification._id!.toHexString(),
        type: notification.type,
        title: notification.title,
        message: notification.message,
        childId: notification.childId?.toHexString(),
        deviceId: notification.deviceId?.toHexString(),
        createdAt: notification.createdAt.toISOString(),
        readAt: notification.readAt?.toISOString()
    }))
    return result
})
