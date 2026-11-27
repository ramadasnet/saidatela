package net.ramadasnet.saidatela.work

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import net.ramadasnet.saidatela.AppGraph

/** Uploads the installed apps inventory (daily and after package changes). */
class AppSyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        if (!AppGraph.isInitialized || !AppGraph.secureStore.isPaired) return Result.success()
        val packageChange = inputData.getBoolean(KEY_PACKAGE_CHANGE, false)
        val ok = AppGraph.sync.syncApps(force = !packageChange, packageChange = packageChange)
        return if (ok || runAttemptCount >= 3) Result.success() else Result.retry()
    }

    companion object {
        const val KEY_PACKAGE_CHANGE = "package-change"
    }
}
