package net.ramadasnet.saidatela.system

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import net.ramadasnet.saidatela.R
import net.ramadasnet.saidatela.domain.BlockReason
import net.ramadasnet.saidatela.ui.MainActivity
import net.ramadasnet.saidatela.ui.screens.blockReasonText

/** Creates the notification channels and posts the child facing notifications. */
class ChildNotifications(private val context: Context) {

    private val manager = NotificationManagerCompat.from(context)

    init {
        createChannels()
    }

    /** Registers the channels: persistent monitor, screen time reminders, protection alerts and blocked apps. */
    private fun createChannels() {
        val system = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        system.createNotificationChannel(
            NotificationChannel(CHANNEL_MONITOR, context.getString(R.string.channel_monitor_name), NotificationManager.IMPORTANCE_LOW).apply {
                description = context.getString(R.string.channel_monitor_description)
                setShowBadge(false)
            }
        )
        system.createNotificationChannel(
            NotificationChannel(CHANNEL_ALLOWANCE, context.getString(R.string.channel_allowance_name), NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = context.getString(R.string.channel_allowance_description)
            }
        )
        system.createNotificationChannel(
            NotificationChannel(CHANNEL_ALERTS, context.getString(R.string.channel_alerts_name), NotificationManager.IMPORTANCE_HIGH).apply {
                description = context.getString(R.string.channel_alerts_description)
            }
        )
        system.createNotificationChannel(
            NotificationChannel(CHANNEL_BLOCKED, context.getString(R.string.channel_blocked_name), NotificationManager.IMPORTANCE_HIGH).apply {
                description = context.getString(R.string.channel_blocked_description)
            }
        )
    }

    /** Persistent low priority notification used by the foreground monitor service. */
    fun monitorNotification(protectionActive: Boolean): Notification = NotificationCompat.Builder(context, CHANNEL_MONITOR)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle(context.getString(R.string.notification_monitor_title))
        .setContentText(context.getString(if (protectionActive) R.string.notification_monitor_text else R.string.notification_monitor_paused))
        .setOngoing(true)
        .setSilent(true)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setCategory(NotificationCompat.CATEGORY_SERVICE)
        .setContentIntent(openAppIntent())
        .build()

    /** "Less than 15 / 5 minutes of allowance left". */
    fun showAllowanceWarning(fiveMinutes: Boolean) {
        val title = if (fiveMinutes) R.string.notification_allowance_5_title else R.string.notification_allowance_15_title
        val text = if (fiveMinutes) R.string.notification_allowance_5_text else R.string.notification_allowance_15_text
        post(ID_ALLOWANCE, CHANNEL_ALLOWANCE, context.getString(title), context.getString(text))
    }

    /** "Device will lock in less than 15 / 5 minutes". */
    fun showWindowWarning(fiveMinutes: Boolean) {
        val title = if (fiveMinutes) R.string.notification_window_5_title else R.string.notification_window_15_title
        val text = if (fiveMinutes) R.string.notification_window_5_text else R.string.notification_window_15_text
        post(ID_WINDOW, CHANNEL_ALLOWANCE, context.getString(title), context.getString(text))
    }

    /** "Your parents gave you N extra minutes". */
    fun showExtraTime(minutes: Int) {
        post(ID_EXTRA_TIME, CHANNEL_ALLOWANCE, context.getString(R.string.notification_extra_time_title), context.resources.getQuantityString(R.plurals.notification_extra_time_text, minutes, minutes))
    }

    /** "<App> was blocked" with the reason, replacing the previous one. */
    fun showBlocked(appName: String, reason: BlockReason) {
        post(ID_BLOCKED, CHANNEL_BLOCKED, context.getString(R.string.notification_blocked_title, appName), context.getString(blockReasonText(reason)))
    }

    /** Persistent alert while a required permission is missing. */
    fun showProtectionIncomplete() {
        val notification = NotificationCompat.Builder(context, CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.notification_incomplete_title))
            .setContentText(context.getString(R.string.notification_incomplete_text))
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ERROR)
            .setContentIntent(openAppIntent())
            .build()
        notifySafely(ID_INCOMPLETE, notification)
    }

    /** Removes the "protection incomplete" alert. */
    fun cancelProtectionIncomplete() {
        manager.cancel(ID_INCOMPLETE)
    }

    /** Cancels every notification (unlink). */
    fun cancelAll() {
        manager.cancelAll()
    }

    /** Posts a simple auto cancelling notification. */
    private fun post(id: Int, channel: String, title: String, text: String) {
        val notification = NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(openAppIntent())
            .build()
        notifySafely(id, notification)
    }

    /** Posts a notification ignoring the missing POST_NOTIFICATIONS permission (Android 13+). */
    private fun notifySafely(id: Int, notification: Notification) {
        try {
            manager.notify(id, notification)
        } catch (ignored: SecurityException) {
            // Notifications permission not granted: nothing else to do.
        }
    }

    /** Pending intent opening the main activity. */
    private fun openAppIntent(): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    companion object {
        const val CHANNEL_MONITOR = "monitor"
        const val CHANNEL_ALLOWANCE = "allowance"
        const val CHANNEL_ALERTS = "alerts"
        const val CHANNEL_BLOCKED = "blocked"

        const val ID_MONITOR = 1
        const val ID_ALLOWANCE = 2
        const val ID_WINDOW = 3
        const val ID_EXTRA_TIME = 4
        const val ID_INCOMPLETE = 5
        const val ID_BLOCKED = 6
    }
}
