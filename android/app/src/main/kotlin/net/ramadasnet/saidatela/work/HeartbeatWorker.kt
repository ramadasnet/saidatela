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

        AppGraph.protection.reactivateIfDue()
        val ok = AppGraph.sync.heartbeat(reason)
        AppGraph.sync.syncApps(force = false)
        AppGraph.sync.flushAcks()
        AppGraph.events.flush()
        AppGraph.protection.flushPending()

        // Foreground services cannot always be started from a worker (Android 12+), but try when allowed.
        MonitorService.start(applicationContext)

        return if (ok || !AppGraph.secureStore.isPaired || runAttemptCount >= 3) Result.success() else Result.retry()
    }

    companion object {
        const val KEY_REASON = "reason"
    }
}
