package com.saidatela.app.sync

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import com.saidatela.app.data.store.QueueStore
import com.saidatela.app.data.store.SecureStore
import com.saidatela.app.data.store.StateStore
import com.saidatela.app.service.EnforcementController
import com.saidatela.app.service.MonitorService
import com.saidatela.app.service.UsageSession
import com.saidatela.app.system.ChildNotifications
import com.saidatela.app.system.ProtectionScheduler
import com.saidatela.app.ui.MainActivity
import com.saidatela.app.work.WorkScheduler

/**
 * Handles the 401 / unlink flow: wipes token, state (guardian code included) and accessibility consent, stops every
 * service and returns to pairing. If device-admin deactivation fails, keeps a durable retry flag for app startup/resume.
 */
class Unlinker(
    private val context: Context,
    private val secureStore: SecureStore,
    private val stateStore: StateStore,
    private val usageSession: UsageSession,
    private val queueStore: QueueStore,
    private val notifications: ChildNotifications,
    private val scheduler: ProtectionScheduler,
    private val resetAccessibilityConsent: () -> Unit,
    private val enforcement: EnforcementController? = null,
    private val removeDeviceAdmin: () -> Boolean = { true }
) {
    private val mutex = Mutex()
    private val cleanupPrefs: SharedPreferences = context.getSharedPreferences(UNLINK_CLEANUP_PREFS, Context.MODE_PRIVATE)
    private val mutablePaired = MutableStateFlow(secureStore.isPaired)

    /** Whether the device currently holds a token; drives the root UI. */
    val paired: StateFlow<Boolean> = mutablePaired

    /** Marks the device as paired (called after a successful pairing). */
    fun markPaired() {
        clearPendingDeviceAdminRemoval(cleanupPrefs)
        mutablePaired.value = true
    }

    /** Retries a device-admin deactivation that failed on an earlier unlink while the device is unpaired. */
    fun retryPendingDeviceAdminRemoval(): Boolean =
        retryPendingDeviceAdminRemoval(cleanupPrefs, secureStore.isPaired, removeDeviceAdmin) { error ->
            Log.w(TAG, "Retry of device admin removal failed: ${error?.message ?: "unavailable"}", error)
        }

    /** Clears everything and shows the pairing screen. Safe to call several times. */
    suspend fun unlink(reason: String) = mutex.withLock {
        if (!secureStore.isPaired && stateStore.read() == null) {
            retryPendingDeviceAdminRemoval()
            return@withLock
        }
        Log.w(TAG, "Unlinking device: $reason")

        // Persist the pending admin removal before clearing state so cancellation or failure can be retried later.
        markPendingDeviceAdminRemoval(cleanupPrefs)

        // Clearing state can close the blocked screen and cancel the coroutine that initiated unlink.
        resetAccessibilityConsent()
        secureStore.clearAll()
        attemptDeviceAdminRemoval(cleanupPrefs, removeDeviceAdmin) { error ->
            Log.w(TAG, "Could not remove device admin during unlink; will retry: ${error?.message ?: "unavailable"}", error)
        }
        stateStore.clear()
        usageSession.resetAfterUnlink()
        queueStore.clear()
        scheduler.cancel()
        WorkScheduler.cancel(context)
        notifications.cancelAll()

        context.stopService(Intent(context, MonitorService::class.java))
        withContext(Dispatchers.Main.immediate) {
            enforcement?.clearActiveBlock()
        }

        mutablePaired.value = false

        val intent = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        try {
            context.startActivity(intent)
        } catch (error: Exception) {
            Log.d(TAG, "Could not open the pairing screen: ${error.message}")
        }
    }

    companion object {
        private const val TAG = "Unlinker"
    }
}

internal const val UNLINK_CLEANUP_PREFS = "saidatela_unlink_cleanup"
internal const val PENDING_DEVICE_ADMIN_REMOVAL_KEY = "pending_device_admin_removal"

/** True when an earlier unlink could not finish deactivating the device admin receiver. */
internal fun hasPendingDeviceAdminRemoval(prefs: SharedPreferences): Boolean =
    prefs.getBoolean(PENDING_DEVICE_ADMIN_REMOVAL_KEY, false)

/** Marks device-admin removal as pending so app startup or resume can retry it if unlink fails mid-way. */
internal fun markPendingDeviceAdminRemoval(prefs: SharedPreferences) {
    prefs.edit().putBoolean(PENDING_DEVICE_ADMIN_REMOVAL_KEY, true).apply()
}

/** Clears the pending device-admin removal marker after deactivation succeeds or the device pairs again. */
internal fun clearPendingDeviceAdminRemoval(prefs: SharedPreferences) {
    prefs.edit().remove(PENDING_DEVICE_ADMIN_REMOVAL_KEY).apply()
}

/**
 * Runs `removeDeviceAdmin`, clearing the pending marker only when deactivation succeeds without error.
 * Any thrown exception or `false` return keeps the marker set and reports the failure via `onFailure`.
 */
internal fun attemptDeviceAdminRemoval(
    prefs: SharedPreferences,
    removeDeviceAdmin: () -> Boolean,
    onFailure: (Throwable?) -> Unit = {}
): Boolean {
    val result = runCatching(removeDeviceAdmin)
    if (result.getOrDefault(false)) {
        clearPendingDeviceAdminRemoval(prefs)
        return true
    }
    markPendingDeviceAdminRemoval(prefs)
    onFailure(result.exceptionOrNull())
    return false
}

/** Retries a pending device-admin removal only while the device is unpaired. */
internal fun retryPendingDeviceAdminRemoval(
    prefs: SharedPreferences,
    isPaired: Boolean,
    removeDeviceAdmin: () -> Boolean,
    onFailure: (Throwable?) -> Unit = {}
): Boolean {
    if (isPaired || !hasPendingDeviceAdminRemoval(prefs)) return true
    return attemptDeviceAdminRemoval(prefs, removeDeviceAdmin, onFailure)
}
