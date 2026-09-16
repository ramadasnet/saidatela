package net.ramadasnet.chapperone.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import kotlinx.coroutines.launch
import net.ramadasnet.chapperone.AppGraph

/** Fired by the AlarmManager when a paused protection must be re-enabled (works offline). */
class ReactivateReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_REACTIVATE) return
        if (!AppGraph.isInitialized || !AppGraph.secureStore.isPaired) return
        Log.i(TAG, "Reactivation alarm fired")

        val pending = goAsync()
        AppGraph.scope.launch {
            try {
                AppGraph.protection.reactivate("auto")
                MonitorService.start(context)
            } finally {
                pending.finish()
            }
        }
    }

    companion object {
        private const val TAG = "ReactivateReceiver"
        const val ACTION_REACTIVATE = "net.ramadasnet.chapperone.action.REACTIVATE"
    }
}
