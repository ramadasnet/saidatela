package net.ramadasnet.saidatela.work

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import net.ramadasnet.saidatela.AppGraph
import net.ramadasnet.saidatela.service.MonitorService

/** Idle heartbeat: sends usage, applies the state, drains the queues and makes sure the monitor service is alive. */
class HeartbeatWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        if (!AppGraph.isInitialized || !AppGraph.secureStore.isPaired) return Result.success()
        val reason = inputData.getString(KEY_REASON) ?: "worker"
        val pushReceivedAt = inputData.getLong(KEY_PUSH_RECEIVED_AT, 0L)

        AppGraph.protection.reactivateIfDue()
        val ok = AppGraph.sync.heartbeat(reason, pushReceivedAt = pushReceivedAt)
        AppGraph.sync.syncApps(force = false)
        if (!ok) AppGraph.sync.drainQueues()

        // Foreground services cannot always be started from a worker (Android 12+), but try when allowed.
        MonitorService.start(applicationContext)

        // A push sync rate limited past the worker's backoff would spend its attempts without sending anything, so
        // run it again once Retry-After ends instead.
        val retryDelay = if (ok || pushReceivedAt == 0L) 0L else AppGraph.sync.heartbeatRetryDelayMillis()
        if (retryDelay > 0L && AppGraph.secureStore.isPaired) {
            WorkScheduler.enqueueImmediateSync(applicationContext, reason, pushReceivedAt, delayMillis = retryDelay)
            return Result.success()
        }

        return if (ok || !AppGraph.secureStore.isPaired || runAttemptCount >= 3) Result.success() else Result.retry()
    }

    companion object {
        const val KEY_REASON = "reason"
        const val KEY_PUSH_RECEIVED_AT = "push-received-at"
    }
}
