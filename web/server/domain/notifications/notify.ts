// Persist dashboard notifications for the parents of a family.
import type {DashboardNotification} from "~~/shared/types/api"
import type {NotificationType} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {insertNotification, listNotifications, markNotificationsRead} from "../../data/records"
import {isUniqueViolation} from "../../data/sql"
import logger from "../../utils/logger"

export interface NotificationInput {
    type: NotificationType
    title: string
    message: string
    childId?: string
    deviceId?: string
}

// Store a notification that the dashboard shows in the bell menu. With `dedupeKey` the notification
// id doubles as the unique marker, so a retry after a partial failure (a job rerun, for example)
// can never post it twice.
export async function addNotification(familyId: string, input: NotificationInput, dedupeKey?: string): Promise<void> {
    try {
        await insertNotification({_id: dedupeKey ?? createId(), familyId, ...input, createdAt: new Date()})
    } catch (error: unknown) {
        if (dedupeKey && isUniqueViolation(error)) {
            return
        }
        throw error
    }
    logger.info("Notifications.add", `Family ${familyId}`, input.type, input.title)
}

// Recent dashboard notifications of a family, serialized. Shared by the API route and MCP.
export async function listFamilyNotifications(familyId: string): Promise<DashboardNotification[]> {
    const notifications = await listNotifications(familyId, 50)
    return notifications.map((notification) => ({
        id: notification._id,
        type: notification.type,
        title: notification.title,
        message: notification.message,
        childId: notification.childId,
        deviceId: notification.deviceId,
        createdAt: notification.createdAt.toISOString(),
        readAt: notification.readAt?.toISOString()
    }))
}

// Mark all notifications of a family as read.
export async function markFamilyNotificationsRead(familyId: string): Promise<void> {
    await markNotificationsRead(familyId, new Date())
}
