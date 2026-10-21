// Persist dashboard notifications for the parents of a family.
import type {NotificationType} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {insertNotification} from "../../data/records"
import logger from "../../utils/logger"

export interface NotificationInput {
    type: NotificationType
    title: string
    message: string
    childId?: string
    deviceId?: string
}

// Store a notification that the dashboard shows in the bell menu.
export async function addNotification(familyId: string, input: NotificationInput): Promise<void> {
    await insertNotification({_id: createId(), familyId, ...input, createdAt: new Date()})
    logger.info("Notifications.add", `Family ${familyId}`, input.type, input.title)
}
