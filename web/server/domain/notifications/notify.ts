// Persist dashboard notifications for the parents of a family.
import {defaultLocale, type Locale, type MessageKey, type MessageParams} from "~~/shared/i18n"
import type {DashboardNotification} from "~~/shared/types/api"
import {importantNotificationTypes, type Doc, type NotificationDocument, type NotificationI18n, type NotificationLevel, type NotificationType} from "~~/shared/types/domain"
import {createId} from "../../data/ids"
import {insertNotification, listNotifications, markNotificationsRead} from "../../data/records"
import {isUniqueViolation} from "../../data/sql"
import {currentLocale, tr} from "../../utils/i18n"
import logger from "../../utils/logger"
import {sendGuardianPush} from "./push"

// Title and message are translation keys under `server.notifications`, filled with `params`.
export interface NotificationInput {
    type: NotificationType
    title: MessageKey
    message: MessageKey
    params?: MessageParams
    childId?: string
    deviceId?: string
}

// Guardian push deliveries still running in the background.
const pendingPushes = new Set<Promise<void>>()

// Store a notification that the dashboard shows in the bell menu. With `dedupeKey` the notification
// id doubles as the unique marker, so a retry after a partial failure (a job rerun, for example)
// can never post it twice. The keys are stored so every parent reads it in their own language.
export async function addNotification(familyId: string, input: NotificationInput, dedupeKey?: string): Promise<void> {
    const {title, message, params, ...rest} = input
    const i18n: NotificationI18n = {title, message, params}
    const english = renderNotification(i18n, defaultLocale, "UTC")
    const id = dedupeKey ?? createId()
    try {
        await insertNotification({_id: id, familyId, ...rest, ...english, i18n, createdAt: new Date()})
    } catch (error: unknown) {
        if (dedupeKey && isUniqueViolation(error)) {
            return
        }
        throw error
    }
    logger.info("Notifications.add", `Family ${familyId}`, input.type, english.title)
    // Deliver in the background: a slow push service must not hold up the request or job that raised it.
    const delivery = sendGuardianPush(familyId, id, input.type, input.childId).catch((error: unknown) => {
        logger.warn("Notifications.push", "Could not deliver dashboard notifications", error)
    })
    pendingPushes.add(delivery)
    void delivery.finally(() => pendingPushes.delete(delivery))
}

// Wait for the background push deliveries started so far (used by tests).
export async function settleGuardianPushes(): Promise<void> {
    await Promise.all(pendingPushes)
}

// Render stored keys in a language. A number param with a plural sibling key of the message (for
// example `promoEnded.children`) becomes that phrase; params ending in "At" are dates in the family timezone.
export function renderNotification(i18n: NotificationI18n, locale: Locale, timeZone: string): {title: string; message: string} {
    const parent = i18n.message.slice(0, i18n.message.lastIndexOf("."))
    const params: MessageParams = {}
    for (const [name, value] of Object.entries(i18n.params ?? {})) {
        const phraseKey = `${parent}.${name}` as MessageKey
        const phrase = typeof value === "number" ? tr(phraseKey, {count: value}, locale) : undefined
        if (phrase !== undefined && phrase !== phraseKey) {
            params[name] = phrase
        } else if (name.endsWith("At") && typeof value === "string" && !Number.isNaN(Date.parse(value))) {
            params[name] = new Date(value).toLocaleString(locale, {dateStyle: "medium", timeStyle: "short", timeZone})
        } else {
            params[name] = value
        }
    }
    return {title: tr(i18n.title, params, locale), message: tr(i18n.message, params, locale)}
}

// Text of a stored notification in a language, falling back to the stored English text when it has
// no keys or a key no longer exists (`tr` returns an unknown key as is).
export function localized(notification: Doc<NotificationDocument>, locale: Locale, timeZone: string): {title: string; message: string} {
    const {i18n} = notification
    if (i18n) {
        const rendered = renderNotification(i18n, locale, timeZone)
        if (rendered.title !== i18n.title && rendered.message !== i18n.message) {
            return rendered
        }
    }
    return {title: notification.title, message: notification.message}
}

// Dashboard notifications of a family, newest first and paged with `before` and `beforeId` (the last item of the previous page), serialized in the requested
// language (by default the language of the current request). Shared by the API route and MCP.
export async function listFamilyNotifications(
    family: {_id: string; timezone: string},
    locale: Locale = currentLocale(),
    page: {limit?: number; before?: Date; beforeId?: string; unreadOnly?: boolean; level?: NotificationLevel} = {}
): Promise<DashboardNotification[]> {
    const types = page.level === "important" ? importantNotificationTypes : undefined
    const notifications = await listNotifications(family._id, page.limit ?? 50, page.before, page.beforeId, page.unreadOnly, types)
    return notifications.map((notification) => ({
        id: notification._id,
        type: notification.type,
        ...localized(notification, locale, family.timezone),
        childId: notification.childId,
        deviceId: notification.deviceId,
        createdAt: notification.createdAt.toISOString(),
        readAt: notification.readAt?.toISOString()
    }))
}

// Mark family notifications visible at the guardian's level as read.
export async function markFamilyNotificationsRead(familyId: string, ids?: string[], level?: NotificationLevel): Promise<void> {
    await markNotificationsRead(familyId, new Date(), ids, level === "important" ? importantNotificationTypes : undefined)
}
