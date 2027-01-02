package com.saidatela.app.service

import android.app.admin.DeviceAdminReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import com.saidatela.app.AppGraph
import com.saidatela.app.R
import com.saidatela.app.data.model.DeviceEvent
import com.saidatela.app.sync.clearPendingDeviceAdminRemoval

/** Device admin hooks: warns before deactivation and reports the removal of the admin as a tamper event. */
class SaidatelaDeviceAdminReceiver : DeviceAdminReceiver() {

    override fun onEnabled(context: Context, intent: Intent) {
        Log.i(TAG, "Device admin enabled")
        if (AppGraph.isInitialized) {
            AppGraph.enforcement.refreshPermissions()
            AppGraph.enforcement.setDeviceAdminRemoved(false)
            AppGraph.enforcement.refreshActiveBlock()
            val state = AppGraph.stateStore.current
            if (!AppGraph.enforcement.permissionRepairNeeded || state == null || !state.protection.active || !state.restricted) {
                AppGraph.notifications.cancelProtectionIncomplete()
            }
        }
    }

    override fun onDisableRequested(context: Context, intent: Intent): CharSequence = context.getString(R.string.device_admin_disable_warning)

    override fun onDisabled(context: Context, intent: Intent) {
        Log.w(TAG, "Device admin disabled")
        clearPendingDeviceAdminRemoval(context)
        if (!AppGraph.isInitialized || !AppGraph.secureStore.isPaired) return
        AppGraph.enforcement.setDeviceAdminRemoved(true)
        val pending = goAsync()
        AppGraph.scope.launch {
            try {
                AppGraph.enforcement.refreshPermissions()
                AppGraph.notifications.showProtectionIncomplete()
                withContext(Dispatchers.Main.immediate) {
                    if (AppGraph.foreground.screenOn) {
                        AppGraph.foreground.current.value?.let(AppGraph.enforcement::onForeground)
                    }
                }
                // There is no dedicated tamper event type in the contract: report it as a protection_disabled event
                // with a distinct method so the timeline shows what happened, bypassing backoff before uninstall.
                AppGraph.events.record(DeviceEvent.PROTECTION_DISABLED, mapOf("method" to "device_admin_removed", "reactivateAt" to null), force = true)
            } finally {
                pending.finish()
            }
        }
    }

    companion object {
        private const val TAG = "DeviceAdmin"
    }
}
