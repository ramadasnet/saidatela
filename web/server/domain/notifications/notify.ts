// Persist dashboard notifications for the parents of a family.
import type {NotificationType} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {insertNotification} from "../../data/records"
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
