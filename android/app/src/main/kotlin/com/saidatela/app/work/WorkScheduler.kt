package net.ramadasnet.saidatela.work

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf
import java.util.concurrent.TimeUnit
import net.ramadasnet.saidatela.BuildConfig

/** Schedules the WorkManager jobs: idle heartbeats, daily app inventory and one-off syncs. */
object WorkScheduler {

    private const val HEARTBEAT_WORK = "saidatela-heartbeat"
    private const val APPS_WORK = "saidatela-apps"
    private const val IMMEDIATE_SYNC_WORK = "saidatela-sync-now"
    private const val APPS_NOW_WORK = "saidatela-apps-now"

    private val networkConstraint = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Registers the periodic jobs (idempotent). */
    fun schedule(context: Context) {
        val manager = WorkManager.getInstance(context)

        val heartbeat = PeriodicWorkRequestBuilder<HeartbeatWorker>(BuildConfig.HEARTBEAT_IDLE_MINUTES.toLong().coerceAtLeast(15L), TimeUnit.MINUTES)
            .setConstraints(networkConstraint)
            .setInputData(workDataOf(HeartbeatWorker.KEY_REASON to "periodic"))
            .build()
        manager.enqueueUniquePeriodicWork(HEARTBEAT_WORK, ExistingPeriodicWorkPolicy.KEEP, heartbeat)

        val apps = PeriodicWorkRequestBuilder<AppSyncWorker>(BuildConfig.APPS_SYNC_HOURS.toLong().coerceAtLeast(1L), TimeUnit.HOURS)
            .setConstraints(networkConstraint)
            .build()
        manager.enqueueUniquePeriodicWork(APPS_WORK, ExistingPeriodicWorkPolicy.KEEP, apps)
    }

    /**
     * Expedited one-off heartbeat, used after a push message. With [delayMillis] (a rate-limited push sync) the run
     * waits that long and is appended after the current one, so the worker scheduling it is not cancelled.
     */
    fun enqueueImmediateSync(context: Context, reason: String, pushReceivedAt: Long, delayMillis: Long = 0L) {
        val builder = OneTimeWorkRequestBuilder<HeartbeatWorker>()
            .setConstraints(networkConstraint)
            .setInputData(workDataOf(HeartbeatWorker.KEY_REASON to reason, HeartbeatWorker.KEY_PUSH_RECEIVED_AT to pushReceivedAt))
        // Expedited work cannot have an initial delay.
        if (delayMillis > 0L) {
            builder.setInitialDelay(delayMillis, TimeUnit.MILLISECONDS)
        } else {
            builder.setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
        }
        val policy = if (delayMillis > 0L) ExistingWorkPolicy.APPEND_OR_REPLACE else ExistingWorkPolicy.REPLACE
        WorkManager.getInstance(context).enqueueUniqueWork(IMMEDIATE_SYNC_WORK, policy, builder.build())
    }

    /** One-off app inventory sync (package added / removed). */
    fun enqueueAppsSync(context: Context) {
        val request = OneTimeWorkRequestBuilder<AppSyncWorker>()
            .setConstraints(networkConstraint)
            .setInitialDelay(2, TimeUnit.SECONDS)
            .setInputData(workDataOf(AppSyncWorker.KEY_PACKAGE_CHANGE to true))
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(APPS_NOW_WORK, ExistingWorkPolicy.REPLACE, request)
    }

    /** Cancels every job (unlink). */
    fun cancel(context: Context) {
        val manager = WorkManager.getInstance(context)
        manager.cancelUniqueWork(HEARTBEAT_WORK)
        manager.cancelUniqueWork(APPS_WORK)
        manager.cancelUniqueWork(IMMEDIATE_SYNC_WORK)
        manager.cancelUniqueWork(APPS_NOW_WORK)
    }
}
