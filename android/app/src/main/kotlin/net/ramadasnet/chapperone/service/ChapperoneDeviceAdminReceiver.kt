package net.ramadasnet.chapperone.service

import android.app.admin.DeviceAdminReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import kotlinx.coroutines.launch
import net.ramadasnet.chapperone.AppGraph
import net.ramadasnet.chapperone.R
import net.ramadasnet.chapperone.data.model.DeviceEvent

/** Device admin hooks: warns before deactivation and reports the removal of the admin as a tamper event. */
class ChapperoneDeviceAdminReceiver : DeviceAdminReceiver() {

    override fun onEnabled(context: Context, intent: Intent) {
        Log.i(TAG, "Device admin enabled")
        if (AppGraph.isInitialized) {
            AppGraph.notifications.cancelProtectionIncomplete()
        }
    }

    override fun onDisableRequested(context: Context, intent: Intent): CharSequence = context.getString(R.string.device_admin_disable_warning)

    override fun onDisabled(context: Context, intent: Intent) {
        Log.w(TAG, "Device admin disabled")
        if (!AppGraph.isInitialized || !AppGraph.secureStore.isPaired) return
        val pending = goAsync()
        AppGraph.scope.launch {
            try {
                // There is no dedicated tamper event type in the contract: report it as a protection_disabled event
                // with a distinct method so the timeline shows what happened.
                AppGraph.events.record(DeviceEvent.PROTECTION_DISABLED, mapOf("method" to "device_admin_removed", "reactivateAt" to null))
                AppGraph.notifications.showProtectionIncomplete()
                AppGraph.enforcement.refreshPermissions()
            } finally {
                pending.finish()
            }
        }
    }

    companion object {
        private const val TAG = "DeviceAdmin"
    }
}
