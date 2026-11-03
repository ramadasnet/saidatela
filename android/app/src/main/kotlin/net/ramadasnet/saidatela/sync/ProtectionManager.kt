package net.ramadasnet.saidatela.sync

import android.content.Context
import android.util.Log
import java.time.Instant
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import net.ramadasnet.saidatela.R
import net.ramadasnet.saidatela.data.api.ApiException
import net.ramadasnet.saidatela.data.api.DeviceApi
import net.ramadasnet.saidatela.data.model.DeactivateRequest
import net.ramadasnet.saidatela.data.model.ProtectionRequest
import net.ramadasnet.saidatela.data.model.ProtectionState
import net.ramadasnet.saidatela.data.store.SecureStore
import net.ramadasnet.saidatela.data.store.StateStore
import net.ramadasnet.saidatela.domain.PinHasher
import net.ramadasnet.saidatela.domain.TimeRules
import net.ramadasnet.saidatela.system.ProtectionScheduler

/**
 * Pauses and resumes protection following docs/device-api.md "Deactivation": offline PIN (reported through
 * POST /api/device/protection, queued when offline) and online code (POST /api/device/deactivate). Also owns the
 * reactivation alarm. The local pause and its pending server report are written atomically (see StateStore) so a
 * concurrent heartbeat can never lose the pause.
 */
class ProtectionManager(
    private val context: Context,
    private val api: DeviceApi,
    private val secureStore: SecureStore,
    private val stateStore: StateStore,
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
        if (!verifyPin(pin)) return Result.failure(IllegalArgumentException(context.getString(R.string.error_wrong_pin)))

        val now = Instant.now()
        val reactivateAt = now.plusSeconds(reactivateAfterMinutes * 60L)
        // The pause and the pending report land in one atomic write: a concurrent applyState can neither miss the
        // report nor overwrite the pause with the older server state.
        applyLocal(
            ProtectionState(active = false, disabledAt = now.toString(), disabledBy = "pin", reactivateAt = reactivateAt.toString()),
            ProtectionRequest(active = false, method = "pin", reactivateAfterMinutes = reactivateAfterMinutes)
        )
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
            // Friendly messages for the unlock dialogs (the server also rate limits deactivate with 429 + Retry-After).
            val message = when (error.statusCode) {
                403, 404 -> context.getString(R.string.error_invalid_code)
                429 -> context.getString(R.string.error_too_many_attempts)
                else -> error.statusMessage
            }
            Result.failure(IllegalStateException(message))
        } catch (error: Exception) {
            Log.d(TAG, "Deactivation failed: ${error.message}")
            Result.failure(IllegalStateException(context.getString(R.string.error_network)))
        }
    }

    /** Re-enables protection; `method` is `auto` (timer) or `manual`. */
    suspend fun reactivate(method: String) {
        val current = stateStore.read()?.protection
        if (current != null && current.active) {
            scheduler.cancel()
            return
        }
        applyLocal(
            ProtectionState(active = true, disabledAt = null, disabledBy = null, reactivateAt = null),
            ProtectionRequest(active = true, method = method)
        )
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

    /** Sends the pending protection report, keeping it queued on network failures and rate limits (429). */
    suspend fun flushPending() {
        val pending = stateStore.peekPendingProtection() ?: run {
            stateStore.setProtectionRetryAt(0L)
            return
        }
        // The deadline is stored with the report so a process restart cannot retry before Retry-After.
        if (System.currentTimeMillis() < stateStore.protectionRetryAt()) return
        try {
            api.reportProtection(pending.request)
            stateStore.clearPendingProtectionIf(pending.generation)
            stateStore.setProtectionRetryAt(0L)
        } catch (error: ApiException) {
            when {
                error.isUnauthorized -> onUnauthorized()
                error.statusCode == 429 -> {
                    // Rate limited: honor Retry-After and keep the report queued.
                    val retryAt = System.currentTimeMillis() + (error.retryAfterSeconds ?: RETRY_SECONDS) * 1000L
                    stateStore.setProtectionRetryAt(retryAt)
                    Log.d(TAG, "Protection report rate limited, retrying in ${(error.retryAfterSeconds ?: RETRY_SECONDS)}s")
                }
                error.statusCode in 400..499 -> {
                    // Rejected for good (for example the server already knows): stop retrying, but only when
                    // the stored report is still the rejected one.
                    Log.w(TAG, "Protection report rejected: ${error.statusMessage}")
                    stateStore.clearPendingProtectionIf(pending.generation)
                }
                else -> Log.d(TAG, "Protection report postponed: ${error.statusMessage}")
            }
        } catch (error: Exception) {
            Log.d(TAG, "Protection report postponed: ${error.message}")
        }
    }

    /** Applies a protection state locally: cached state, pending report (when any), alarm and change notification. */
    suspend fun applyLocal(protection: ProtectionState, pending: ProtectionRequest? = null) {
        if (pending != null) {
            stateStore.applyLocalProtection(protection, pending)
        } else {
            stateStore.updateProtection(protection)
        }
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
        private const val RETRY_SECONDS = 60
    }
}
