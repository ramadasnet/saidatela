import * as webPush from "web-push"
import {z} from "zod"
import {isImportantNotification, type NotificationType} from "~~/shared/types/domain"
import {getOrCreateVapidKeys, listFamilyPushSubscriptions, removePushSubscription} from "../../data/push-subscriptions"
import {hashSecret, hashesMatch} from "../../utils/codes"
import {preferredLocale, tr} from "../../utils/i18n"
import logger from "../../utils/logger"
import {getSettings} from "../../utils/settings"

// Only deliver to browser push services, never to arbitrary user-provided HTTPS URLs.
export const pushEndpointSchema = z
    .string()
    .max(4096)
    .refine((value) => {
        const url = URL.parse(value)
        if (!url || url.protocol !== "https:" || url.port || url.username || url.password || url.hash || url.href !== value) {
            return false
        }
        const {hostname, pathname} = url
        const fcm = hostname === "fcm.googleapis.com" || hostname.endsWith(".google.com")
        return (
            (fcm && /^\/(?:fcm\/send|wp)\/(?:[\w.=:~+-]|%3[aA])+$/.test(pathname)) ||
            (hostname === "updates.push.services.mozilla.com" && pathname.startsWith("/wpush/")) ||
            hostname === "web.push.apple.com" ||
            hostname.endsWith(".notify.windows.com")
        )
    })

export const pushSubscriptionSchema = z.object({
    endpoint: pushEndpointSchema,
    keys: z.object({
        p256dh: z.string().regex(/^B[A-Za-z0-9_-]{86}$/),
        auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/)
    })
})

export const pushRecoverySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)

export function pushRecoveryProof(userId: string) {
    return hashSecret(`dashboard-push-recovery:${userId}`)
}

export function matchesPushRecovery(userId: string, proof: string) {
    return hashesMatch(pushRecoveryProof(userId), proof)
}

export async function guardianPushConfig() {
    const {webPush: config, app} = getSettings()
    const subject = config.subject || `mailto:${app.support.email}`
    if (config.publicKey && config.privateKey) {
        return {publicKey: config.publicKey, privateKey: config.privateKey, subject}
    }
    const keys = await getOrCreateVapidKeys(() => webPush.generateVAPIDKeys())
    return {...keys, subject}
}

// OS notifications may be shown on a locked screen. Keep names and activity details in the dashboard.
export async function sendGuardianPush(familyId: string, id: string, type: NotificationType, childId?: string): Promise<void> {
    const familySubscriptions = await listFamilyPushSubscriptions(familyId)
    const subscriptions = isImportantNotification(type) ? familySubscriptions : familySubscriptions.filter(({notificationLevel}) => notificationLevel !== "important")
    if (subscriptions.length === 0) {
        return
    }
    const vapidDetails = await guardianPushConfig()
    const timeRequest = type === "time_requested"
    const url = timeRequest && childId ? `/dashboard/children/${encodeURIComponent(childId)}?tab=time` : "/dashboard/notifications"
    await Promise.all(
        subscriptions.map(async ({endpoint, auth, p256dh, userId, locale}) => {
            const language = preferredLocale(locale)
            const body = tr(timeRequest ? "server.notifications.push.timeRequest" : "server.notifications.push.activity", undefined, language)
            const keys = {auth, p256dh}
            try {
                await webPush.sendNotification({endpoint, keys}, JSON.stringify({title: "Saidatela", body, url, id}), {vapidDetails, TTL: 3600, timeout: 3000})
            } catch (error: unknown) {
                const status = error && typeof error === "object" && "statusCode" in error ? error.statusCode : undefined
                if (status === 404 || status === 410) {
                    await removePushSubscription(userId, endpoint, keys)
                } else {
                    logger.warn("Notifications.push", typeof status === "number" ? `Push service returned ${status}` : "Push delivery failed")
                }
            }
        })
    )
}
