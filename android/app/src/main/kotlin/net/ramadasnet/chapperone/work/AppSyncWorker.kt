package net.ramadasnet.chapperone.work

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import net.ramadasnet.chapperone.AppGraph

/** Uploads the installed apps inventory (daily and after package changes). */
class AppSyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        if (!AppGraph.isInitialized || !AppGraph.secureStore.isPaired) return Result.success()
        val ok = AppGraph.sync.syncApps(force = true)
        return if (ok || runAttemptCount >= 3) Result.success() else Result.retry()
    }
}
