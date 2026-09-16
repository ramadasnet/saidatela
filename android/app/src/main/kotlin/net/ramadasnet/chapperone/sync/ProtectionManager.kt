package net.ramadasnet.chapperone.sync

import android.util.Log
import java.time.Instant
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import net.ramadasnet.chapperone.data.api.ApiException
import net.ramadasnet.chapperone.data.api.DeviceApi
import net.ramadasnet.chapperone.data.model.DeactivateRequest
import net.ramadasnet.chapperone.data.model.ProtectionRequest
import net.ramadasnet.chapperone.data.model.ProtectionState
import net.ramadasnet.chapperone.data.store.QueueStore
import net.ramadasnet.chapperone.data.store.SecureStore
import net.ramadasnet.chapperone.data.store.StateStore
import net.ramadasnet.chapperone.domain.PinHasher
import net.ramadasnet.chapperone.domain.TimeRules
import net.ramadasnet.chapperone.system.ProtectionScheduler

/**
 * Pauses and resumes protection following docs/device-api.md "Deactivation": offline PIN (reported through
 * POST /api/device/protection, queued when offline) and online code (POST /api/device/deactivate). Also owns the
 * reactivation alarm.
 */
class ProtectionManager(
    private val api: DeviceApi,
    private val secureStore: SecureStore,
    private val stateStore: StateStore,
    private val queueStore: QueueStore,
    private val scheduler: ProtectionScheduler,
    private val onUnauthorized: suspend () -> Unit
) {
    private val mutableChanges = MutableStateFlow(0L)

    /** Emits whenever the local protection state changes (UI and enforcement refresh). */
    val changes: StateFlow<Long> = mutableChanges

    /** True when an offline PIN is configured. */
    val hasPin: Boolean
        get() = secureStore.hasPin

    /** Verifies the PIN against the stored hash. */
    fun verifyPin(pin: String): Boolean {
        val hash = secureStore.pinHash ?: return false
        val salt = secureStore.pinSalt ?: return false
        return PinHasher.verify(pin, salt, hash)
    }

    /** Stores a new PIN (4-8 digits). Returns false when invalid. */
    fun setPin(pin: String): Boolean {
        if (!PinHasher.isValidPin(pin)) return false
        val salt = PinHasher.newSalt()
        secureStore.savePin(PinHasher.hash(pin, salt), salt)
        return true
    }

    /** Removes the PIN. */
    fun clearPin() {
        secureStore.clearPin()
    }

    /**
     * Pauses protection with the offline PIN. `reactivateAfterMinutes` must be 10 or 60. Enforcement stops
     * immediately; the server report is queued when it cannot be delivered.
     */
    suspend fun disableWithPin(pin: String, reactivateAfterMinutes: Int): Result<Unit> {
        if (reactivateAfterMinutes != 10 && reactivateAfterMinutes != 60) return Result.failure(IllegalArgumentException("Auto reactivation must be 10 or 60 minutes"))
        if (!verifyPin(pin)) return Result.failure(IllegalArgumentException("Wrong PIN"))

        val now = Instant.now()
        val reactivateAt = now.plusSeconds(reactivateAfterMinutes * 60L)
        applyLocal(ProtectionState(active = false, disabledAt = now.toString(), disabledBy = "pin", reactivateAt = reactivateAt.toString()))

        val request = ProtectionRequest(active = false, method = "pin", reactivateAfterMinutes = reactivateAfterMinutes)
        queueStore.setPendingProtection(request)
        flushPending()
        return Result.success(Unit)
    }

    /**
     * Pauses protection with an online one time code. `reactivateAfterMinutes` is optional (10, 60, 1440 or null).
     * Requires connectivity: the server validates the code.
     */
    suspend fun disableWithCode(code: String, reactivateAfterMinutes: Int?): Result<Unit> {
        if (reactivateAfterMinutes != null && reactivateAfterMinutes !in listOf(10, 60, 1440)) return Result.failure(IllegalArgumentException("Invalid auto reactivation"))
        return try {
            val response = api.deactivate(DeactivateRequest(code = code.trim().uppercase(), reactivateAfterMinutes = reactivateAfterMinutes))
            applyLocal(response.protection)
            Result.success(Unit)
        } catch (error: ApiException) {
            if (error.isUnauthorized) onUnauthorized()
            Result.failure(error)
        } catch (error: Exception) {
            Result.failure(error)
        }
    }

    /** Re-enables protection; `method` is `auto` (timer) or `manual`. */
    suspend fun reactivate(method: String) {
        val current = stateStore.read()?.protection
        if (current != null && current.active) {
            scheduler.cancel()
            return
        }
        applyLocal(ProtectionState(active = true, disabledAt = null, disabledBy = null, reactivateAt = null))
        queueStore.setPendingProtection(ProtectionRequest(active = true, method = method))
        flushPending()
    }

    /** Re-enables protection when the stored `reactivateAt` is in the past (fallback when the alarm was missed). */
    suspend fun reactivateIfDue() {
        val protection = stateStore.read()?.protection ?: return
        if (protection.active) return
        val due = TimeRules.parseInstant(protection.reactivateAt) ?: return
        if (!due.isAfter(Instant.now())) {
            reactivate("auto")
        }
    }

    /** Sends the pending protection report, keeping it queued on network failures. */
    suspend fun flushPending() {
        val pending = queueStore.pendingProtection() ?: return
        try {
            api.reportProtection(pending)
            queueStore.setPendingProtection(null)
        } catch (error: ApiException) {
            if (error.isUnauthorized) {
                onUnauthorized()
            } else if (error.statusCode in 400..499) {
                // Rejected for good (for example the server already knows): stop retrying.
                Log.w(TAG, "Protection report rejected: ${error.statusMessage}")
                queueStore.setPendingProtection(null)
            }
        } catch (error: Exception) {
            Log.d(TAG, "Protection report postponed: ${error.message}")
        }
    }

    /** Applies a protection state locally: cached state, alarm and change notification. */
    suspend fun applyLocal(protection: ProtectionState) {
        stateStore.updateProtection(protection)
        syncAlarm(protection)
        mutableChanges.value = System.currentTimeMillis()
    }

    /** Schedules or cancels the reactivation alarm to match the protection state. */
    fun syncAlarm(protection: ProtectionState) {
        val reactivateAt = if (protection.active) null else TimeRules.parseInstant(protection.reactivateAt)
        if (reactivateAt != null) scheduler.schedule(reactivateAt.toEpochMilli()) else scheduler.cancel()
    }

    companion object {
        private const val TAG = "ProtectionManager"
    }
}
