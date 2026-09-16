package net.ramadasnet.chapperone.system

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import net.ramadasnet.chapperone.service.ReactivateReceiver

/** Schedules the alarm that re-enables protection at `reactivateAt`, exact when the OS allows it. */
class ProtectionScheduler(private val context: Context) {

    private val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager

    /** Schedules (replacing any previous one) the reactivation alarm at the given epoch millis. */
    fun schedule(atEpochMillis: Long) {
        val trigger = maxOf(atEpochMillis, System.currentTimeMillis() + 1_000L)
        val pending = pendingIntent()
        val exactAllowed = Build.VERSION.SDK_INT < 31 || alarmManager.canScheduleExactAlarms()
        try {
            if (exactAllowed) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, trigger, pending)
            } else {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, trigger, pending)
            }
        } catch (error: SecurityException) {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, trigger, pending)
        }
    }

    /** Cancels the reactivation alarm. */
    fun cancel() {
        alarmManager.cancel(pendingIntent())
    }

    /** Broadcast to ReactivateReceiver. */
    private fun pendingIntent(): PendingIntent {
        val intent = Intent(context, ReactivateReceiver::class.java).setAction(ReactivateReceiver.ACTION_REACTIVATE)
        return PendingIntent.getBroadcast(context, REQUEST_CODE, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    companion object {
        private const val REQUEST_CODE = 4201
    }
}
