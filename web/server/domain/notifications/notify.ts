// Persist dashboard notifications for the parents of a family.
import type {ObjectId} from "mongodb"
import type {NotificationType} from "~~/shared/types/domain"
import {collections} from "../../data/collections"
import logger from "../../utils/logger"

export interface NotificationInput {
    type: NotificationType
    title: string
    message: string
    childId?: ObjectId
    deviceId?: ObjectId
}

// Store a notification that the dashboard shows in the bell menu.
export async function addNotification(familyId: ObjectId, input: NotificationInput): Promise<void> {
    const db = await collections()
    await db.notifications.insertOne({familyId, ...input, createdAt: new Date()})
    logger.info("Notifications.add", `Family ${familyId.toHexString()}`, input.type, input.title)
}
