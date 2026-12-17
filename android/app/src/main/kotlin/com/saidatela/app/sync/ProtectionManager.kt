package com.saidatela.app.sync

import android.content.Context
import android.util.Log
import java.time.Instant
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import com.saidatela.app.R
import com.saidatela.app.data.api.ApiException
import com.saidatela.app.data.api.DeviceApi
import com.saidatela.app.data.model.ProtectionRequest
import com.saidatela.app.data.model.ProtectionState
import com.saidatela.app.data.store.StateStore
import com.saidatela.app.domain.GuardianCode
import com.saidatela.app.domain.TimeRules
import com.saidatela.app.system.ProtectionScheduler

/**
 * Pauses and resumes protection following docs/device-api.md "Deactivation": a guardian code verified offline pauses
 * protection locally and is reported through POST /api/device/protection (queued when offline). Also owns the
 * reactivation alarm. The local pause and its pending server report are written atomically (see StateStore) so a
 * concurrent heartbeat can never lose the pause.
 */
class ProtectionManager(
    private val context: Context,
    private val api: DeviceApi,
    private val stateStore: StateStore,
    private val scheduler: ProtectionScheduler,
    private val onUnauthorized: suspend () -> Unit
) {
    private val mutableChanges = MutableStateFlow(0L)

    /** Emits whenever the local protection state changes (UI and enforcement refresh). */
    val changes: StateFlow<Long> = mutableChanges

    fun hasActiveGuardianPause(): Boolean = hasActiveGuardianPause(stateStore.current?.protection, Instant.now())

    /**
     * Pauses protection with a guardian code verified offline. `reactivateAfterMinutes` must be one of
     * [PAUSE_MINUTES]. Enforcement stops immediately; the server report is queued when it cannot be delivered.
     */
    suspend fun pauseWithGuardianCode(code: String, reactivateAfterMinutes: Int): Result<Unit> {
        if (reactivateAfterMinutes !in PAUSE_MINUTES) return Result.failure(IllegalArgumentException("Invalid auto reactivation"))
        val config = stateStore.read()?.guardianCode?.takeIf { it.secret.isNotBlank() }
            ?: return Result.failure(IllegalStateException(context.getString(R.string.error_guardian_code_missing)))

        val now = Instant.now()
        val counter = GuardianCode.verify(code, config, now.epochSecond, stateStore.lastGuardianCounter())
        // The counter is stored atomically so a code can never pause protection twice.
        if (counter == null || !stateStore.acceptGuardianCounter(counter)) {
            return Result.failure(IllegalArgumentException(context.getString(R.string.error_guardian_code_wrong)))
        }

        val reactivateAt = now.plusSeconds(reactivateAfterMinutes * 60L)
        // The pause and the pending report land in one atomic write: a concurrent applyState can neither miss the
        // report nor overwrite the pause with the older server state.
        applyLocal(
            ProtectionState(active = false, disabledAt = now.toString(), disabledBy = "code", reactivateAt = reactivateAt.toString()),
            ProtectionRequest(active = false, method = "code", reactivateAfterMinutes = reactivateAfterMinutes)
        )
        flushPending()
        return Result.success(Unit)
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
    suspend fun reactivateIfDue(useCachedState: Boolean = false) {
        if (useCachedState) {
            stateStore.current?.protection?.let {
                if (!isReactivationDue(it)) return
            }
        }
        val protection = stateStore.read()?.protection ?: return
        if (isReactivationDue(protection)) reactivate("auto")
    }

    private fun isReactivationDue(protection: ProtectionState): Boolean {
        if (protection.active) return false
        val due = TimeRules.parseInstant(protection.reactivateAt) ?: return false
        return !due.isAfter(Instant.now())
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

        /** Pause durations a guardian can choose: 10 minutes, 1 hour and 24 hours. */
        val PAUSE_MINUTES = listOf(10, 60, 1440)

        /** Pause duration selected by default. */
        const val DEFAULT_PAUSE_MINUTES = 10
    }
}

internal fun hasActiveGuardianPause(protection: ProtectionState?, now: Instant): Boolean =
    protection?.active == false && protection.disabledBy == "code" &&
        TimeRules.parseInstant(protection.reactivateAt)?.isAfter(now) == true
