package com.saidatela.app.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.saidatela.app.AppGraph
import com.saidatela.app.work.WorkScheduler

/** Manifest receiver for package removals (still delivered to manifest receivers); triggers an app inventory sync. */
class PackageChangeReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_PACKAGE_FULLY_REMOVED) return
        if (!AppGraph.isInitialized || !AppGraph.secureStore.isPaired) return
        AppGraph.sync.invalidateAppInventory()
        WorkScheduler.enqueueAppsSync(context)
    }
}
