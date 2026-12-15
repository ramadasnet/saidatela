package com.saidatela.app.system

import android.app.usage.UsageEvents
import android.app.usage.UsageEventsQuery
import android.app.usage.UsageStatsManager
import android.content.Context
import android.os.Build

/** Fallback foreground app detection through UsageStatsManager, used when the accessibility service is not enabled. */
class UsageStatsForeground(context: Context) {

    private val usageStats = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    private var lastPackage: String? = null
    private var lastTimestamp: Long = 0L

    /** Package that most recently moved to the foreground within the last `lookbackMillis`, or the last known one. */
    fun current(lookbackMillis: Long = 60_000L): String? {
        val end = System.currentTimeMillis()
        val events = try {
            val begin = maxOf(lastTimestamp, end - lookbackMillis)
            if (Build.VERSION.SDK_INT >= 35) {
                usageStats.queryEvents(UsageEventsQuery.Builder(begin, end)
                    .setEventTypes(UsageEvents.Event.ACTIVITY_RESUMED).build())
            } else {
                usageStats.queryEvents(begin, end)
            }
        } catch (error: Exception) {
            return lastPackage
        } ?: return lastPackage

        val event = UsageEvents.Event()
        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            val type = event.eventType
            val resumed = if (Build.VERSION.SDK_INT >= 29) type == UsageEvents.Event.ACTIVITY_RESUMED else type == UsageEvents.Event.MOVE_TO_FOREGROUND
            if (resumed && event.timeStamp >= lastTimestamp) {
                lastPackage = event.packageName
                lastTimestamp = event.timeStamp
            }
        }
        return lastPackage
    }
}
