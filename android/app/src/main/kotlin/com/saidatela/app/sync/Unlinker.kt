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
class Unlinker internal constructor(
    private val cleanupPrefs: SharedPreferences,
    private val isPairedProvider: () -> Boolean,
    private val isStateEmpty: suspend () -> Boolean,
    private val clearSecureStore: () -> Unit,
    private val resetAccessibilityConsent: () -> Unit,
    private val removeDeviceAdmin: () -> Boolean = { true },
    private val clearRuntimeState: suspend () -> Unit = {},
    private val openPairingScreen: () -> Unit = {}
) {
    constructor(
        context: Context,
        secureStore: SecureStore,
        stateStore: StateStore,
        usageSession: UsageSession,
        queueStore: QueueStore,
        notifications: ChildNotifications,
        scheduler: ProtectionScheduler,
        resetAccessibilityConsent: () -> Unit,
        enforcement: EnforcementController? = null,
        removeDeviceAdmin: () -> Boolean = { true }
    ) : this(
        cleanupPrefs = context.getSharedPreferences(UNLINK_CLEANUP_PREFS, Context.MODE_PRIVATE),
        isPairedProvider = { secureStore.isPaired },
        isStateEmpty = { stateStore.read() == null },
        clearSecureStore = secureStore::clearAll,
        resetAccessibilityConsent = resetAccessibilityConsent,
        removeDeviceAdmin = removeDeviceAdmin,
        clearRuntimeState = {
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
        },
        openPairingScreen = {
            val intent = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
            try {
                context.startActivity(intent)
            } catch (error: Exception) {
                Log.d(TAG, "Could not open the pairing screen: ${error.message}")
            }
        }
    )

    private val mutex = Mutex()
    private val mutablePaired = MutableStateFlow(isPairedProvider())

    /** Whether the device currently holds a token; drives the root UI. */
    val paired: StateFlow<Boolean> = mutablePaired

    /** Marks the device as paired (called after a successful pairing). */
    fun markPaired() {
        clearPendingDeviceAdminRemoval(cleanupPrefs)
        mutablePaired.value = true
    }

    /** Retries a device-admin deactivation that failed on an earlier unlink while the device is unpaired. */
    fun retryPendingDeviceAdminRemoval(): Boolean =
        retryPendingDeviceAdminRemoval(cleanupPrefs, isPairedProvider(), removeDeviceAdmin) { error ->
            Log.w(TAG, "Retry of device admin removal failed: ${error?.message ?: "still active or unavailable"}", error)
        }

    /** Clears everything and shows the pairing screen. Safe to call several times. */
    suspend fun unlink(reason: String) = mutex.withLock {
        if (!isPairedProvider() && isStateEmpty()) {
            retryPendingDeviceAdminRemoval()
            return@withLock
        }
        Log.w(TAG, "Unlinking device: $reason")

        // Persist the pending admin removal before clearing state so cancellation or failure can be retried later.
        markPendingDeviceAdminRemoval(cleanupPrefs)

        // Clearing state can close the blocked screen and cancel the coroutine that initiated unlink.
        resetAccessibilityConsent()
        clearSecureStore()
        attemptDeviceAdminRemoval(cleanupPrefs, removeDeviceAdmin) { error ->
            Log.w(TAG, "Could not remove device admin during unlink; will retry: ${error?.message ?: "still active or unavailable"}", error)
        }
        clearRuntimeState()

        mutablePaired.value = false

        openPairingScreen()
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

/** Clears the pending device-admin removal marker using the app's cleanup preferences (e.g. from `onDisabled`). */
internal fun clearPendingDeviceAdminRemoval(context: Context) {
    clearPendingDeviceAdminRemoval(context.getSharedPreferences(UNLINK_CLEANUP_PREFS, Context.MODE_PRIVATE))
}

/**
 * Runs `removeDeviceAdmin`, clearing the pending marker only when deactivation is confirmed without error.
 * Marks pending before calling `removeDeviceAdmin` so an asynchronous `onDisabled` callback clearing the marker
 * during the call is not overwritten. Any thrown exception or `false` return keeps the marker set and reports
 * the failure via `onFailure`.
 */
internal fun attemptDeviceAdminRemoval(
    prefs: SharedPreferences,
    removeDeviceAdmin: () -> Boolean,
    onFailure: (Throwable?) -> Unit = {}
): Boolean {
    markPendingDeviceAdminRemoval(prefs)
    val result = runCatching(removeDeviceAdmin)
    if (result.getOrDefault(false)) {
        clearPendingDeviceAdminRemoval(prefs)
        return true
    }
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
