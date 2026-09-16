package net.ramadasnet.chapperone.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import kotlinx.coroutines.launch
import net.ramadasnet.chapperone.AppGraph
import net.ramadasnet.chapperone.work.WorkScheduler

/** Restarts the monitor service and the periodic work after a reboot or an app update. */
class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_LOCKED_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        if (!AppGraph.isInitialized || !AppGraph.secureStore.isPaired) return

        Log.i(TAG, "Resuming protection after $action")
        WorkScheduler.schedule(context)
        MonitorService.start(context)

        val pending = goAsync()
        AppGraph.scope.launch {
            try {
                AppGraph.stateStore.read()?.let { AppGraph.protection.syncAlarm(it.protection) }
                AppGraph.protection.reactivateIfDue()
            } finally {
                pending.finish()
            }
        }
    }

    companion object {
        private const val TAG = "BootReceiver"
    }
}
