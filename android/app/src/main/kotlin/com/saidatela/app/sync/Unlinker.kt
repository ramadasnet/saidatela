package net.ramadasnet.saidatela.sync

import android.content.Context
import android.content.Intent
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import net.ramadasnet.saidatela.data.store.QueueStore
import net.ramadasnet.saidatela.data.store.SecureStore
import net.ramadasnet.saidatela.data.store.StateStore
import net.ramadasnet.saidatela.service.DnsVpnService
import net.ramadasnet.saidatela.service.EnforcementController
import net.ramadasnet.saidatela.service.MonitorService
import net.ramadasnet.saidatela.service.UsageSession
import net.ramadasnet.saidatela.system.ChildNotifications
import net.ramadasnet.saidatela.system.ProtectionScheduler
import net.ramadasnet.saidatela.ui.MainActivity
import net.ramadasnet.saidatela.work.WorkScheduler

/** Handles the 401 / unlink flow: wipes token, state (guardian code included), stops every service and returns to pairing. */
class Unlinker(
    private val context: Context,
    private val secureStore: SecureStore,
    private val stateStore: StateStore,
    private val usageSession: UsageSession,
    private val queueStore: QueueStore,
    private val notifications: ChildNotifications,
    private val scheduler: ProtectionScheduler,
    private val enforcement: EnforcementController? = null
) {
    private val mutex = Mutex()
    private val mutablePaired = MutableStateFlow(secureStore.isPaired)

    /** Whether the device currently holds a token; drives the root UI. */
    val paired: StateFlow<Boolean> = mutablePaired

    /** Marks the device as paired (called after a successful pairing). */
    fun markPaired() {
        mutablePaired.value = true
    }

    /** Clears everything and shows the pairing screen. Safe to call several times. */
    suspend fun unlink(reason: String) = mutex.withLock {
        if (!secureStore.isPaired && stateStore.read() == null) return@withLock
        Log.w(TAG, "Unlinking device: $reason")

        secureStore.clearAll()
        stateStore.clear()
        usageSession.resetAfterUnlink()
        queueStore.clear()
        scheduler.cancel()
        WorkScheduler.cancel(context)
        notifications.cancelAll()

        context.stopService(Intent(context, MonitorService::class.java))
        DnsVpnService.stop(context)
        enforcement?.clearActiveBlock()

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
