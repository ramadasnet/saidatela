package com.saidatela.app.data.store

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.serialization.Serializable
import com.saidatela.app.data.api.AppJson
import com.saidatela.app.data.model.DeviceState
import com.saidatela.app.data.model.ProtectionRequest
import com.saidatela.app.data.model.ProtectionState

/** A queued protection report plus the generation that distinguishes identical payloads. */
data class StoredPendingProtection(val generation: Long, val request: ProtectionRequest)

@Serializable
private data class PendingProtectionEnvelope(val generation: Long, val request: ProtectionRequest)

/**
 * Persists the last device state received from the server, the onboarding progress and the last accepted guardian
 * code counter.
 * The state is also kept in memory (`state`) so enforcement can read it synchronously.
 */
class StateStore(
    private val dataStore: DataStore<Preferences>,
    scope: CoroutineScope
) {
    /** Latest known device state, null until the first state is stored. Eagerly loaded from disk. */
    val state: StateFlow<DeviceState?> = dataStore.data
        .map { prefs -> prefs[KEY_STATE] }
        .distinctUntilChanged()
        .map { raw -> raw?.let(::decode) }
        .stateIn(scope, SharingStarted.Eagerly, null)

    /** Onboarding step, or null while loading from disk. */
    val onboardingStep: StateFlow<String?> = dataStore.data
        .map { prefs -> prefs[KEY_ONBOARDING] ?: STEP_PERMISSIONS }
        .stateIn(scope, SharingStarted.Eagerly, null)

    /** Synchronous access to the cached state. */
    val current: DeviceState?
        get() = state.value

    /** Reads the state from disk (waits for the DataStore). */
    suspend fun read(): DeviceState? = dataStore.data.first()[KEY_STATE]?.let { decode(it) }

    /** Stores a new state coming from the server. */
    suspend fun save(state: DeviceState) {
        dataStore.edit { prefs ->
            prefs[KEY_STATE] = AppJson.encodeToString(DeviceState.serializer(), state)
            prefs[KEY_STATE_SAVED_AT] = System.currentTimeMillis()
        }
    }

    /**
     * Stores a state coming from the server, keeping the local protection while a protection report is pending so
     * a heartbeat response that predates a local pause / resume can never overwrite it. The merge happens inside a
     * single atomic write. Returns the stored state.
     */
    suspend fun saveServerState(server: DeviceState): DeviceState {
        var stored = server
        dataStore.edit { prefs ->
            val pending = prefs[KEY_PENDING_PROTECTION]
            val cached = prefs[KEY_STATE]?.let { decode(it) }
            stored = if (pending != null && cached != null) server.copy(protection = cached.protection) else server
            prefs[KEY_STATE] = AppJson.encodeToString(DeviceState.serializer(), stored)
            prefs[KEY_STATE_SAVED_AT] = System.currentTimeMillis()
        }
        return stored
    }

    /** Updates only the protection part of the cached state (local pause / reactivation). */
    suspend fun updateProtection(protection: ProtectionState) {
        val existing = read() ?: return
        save(existing.copy(protection = protection))
    }

    /**
     * Applies a local protection change (guardian code pause / resume) together with its pending server report in one atomic
     * write. Writing both together makes the pause + pending flag atomic w.r.t. [saveServerState]: a concurrent
     * heartbeat can never replace the pause with the older server state before the report exists.
     */
    suspend fun applyLocalProtection(protection: ProtectionState, pending: ProtectionRequest): Long {
        var generation = 1L
        dataStore.edit { prefs ->
            val existing = prefs[KEY_STATE]?.let { decode(it) }
            if (existing != null) {
                prefs[KEY_STATE] = AppJson.encodeToString(DeviceState.serializer(), existing.copy(protection = protection))
                prefs[KEY_STATE_SAVED_AT] = System.currentTimeMillis()
            }
            generation = (decodePending(prefs[KEY_PENDING_PROTECTION])?.generation ?: 0L) + 1L
            prefs[KEY_PENDING_PROTECTION] = AppJson.encodeToString(PendingProtectionEnvelope.serializer(), PendingProtectionEnvelope(generation, pending))
        }
        return generation
    }

    /** Pending POST /api/device/protection body that could not be delivered yet. */
    suspend fun pendingProtection(): ProtectionRequest? = peekPendingProtection()?.request

    /** Pending report including the generation written with it. */
    suspend fun peekPendingProtection(): StoredPendingProtection? = decodePending(dataStore.data.first()[KEY_PENDING_PROTECTION])

    /** Removes the pending protection report after the server accepted it. */
    suspend fun clearPendingProtection() {
        dataStore.edit { prefs -> prefs.remove(KEY_PENDING_PROTECTION) }
    }

    /**
     * Removes the pending protection report only when it is still the generation that was sent. Comparing the
     * payload is not enough: a newer identical pause (same method and duration) must survive the older response.
     */
    suspend fun clearPendingProtectionIf(generation: Long) {
        dataStore.edit { prefs ->
            val current = decodePending(prefs[KEY_PENDING_PROTECTION])
            if (current?.generation == generation) {
                prefs.remove(KEY_PENDING_PROTECTION)
            }
        }
    }

    /** Earliest time a pending protection report may be sent again (0 when there is no backoff). Survives process death. */
    suspend fun protectionRetryAt(): Long = dataStore.data.first()[KEY_PROTECTION_RETRY_AT] ?: 0L

    /** Persists the protection-report backoff. `0` clears it. */
    suspend fun setProtectionRetryAt(at: Long) {
        dataStore.edit { prefs ->
            if (at <= 0L) prefs.remove(KEY_PROTECTION_RETRY_AT) else prefs[KEY_PROTECTION_RETRY_AT] = at
        }
    }

    /** Counter of the last accepted guardian code, null when none was accepted since pairing. */
    suspend fun lastGuardianCounter(): Long? = dataStore.data.first()[KEY_GUARDIAN_COUNTER]

    /**
     * Records an accepted guardian code counter. Returns false (and keeps the stored one) when it is not strictly
     * greater than the last accepted counter, so the same code can never be used twice, even concurrently.
     */
    suspend fun acceptGuardianCounter(counter: Long): Boolean {
        var accepted = false
        dataStore.edit { prefs ->
            val last = prefs[KEY_GUARDIAN_COUNTER]
            if (last == null || counter > last) {
                prefs[KEY_GUARDIAN_COUNTER] = counter
                accepted = true
            }
        }
        return accepted
    }

    /** Reads the current onboarding step. */
    suspend fun readOnboardingStep(): String = dataStore.data.first()[KEY_ONBOARDING] ?: STEP_PERMISSIONS

    /** Moves the onboarding to another step. */
    suspend fun setOnboardingStep(step: String) {
        dataStore.edit { prefs -> prefs[KEY_ONBOARDING] = step }
    }

    /** Timestamp of the last successful sync with the server. */
    suspend fun lastSyncAt(): Long = dataStore.data.first()[KEY_STATE_SAVED_AT] ?: 0L

    /** Removes the state, the onboarding progress and the guardian code counter (unlink). */
    suspend fun clear() {
        dataStore.edit { prefs ->
            prefs.remove(KEY_STATE)
            prefs.remove(KEY_STATE_SAVED_AT)
            prefs.remove(KEY_ONBOARDING)
            prefs.remove(KEY_PENDING_PROTECTION)
            prefs.remove(KEY_PROTECTION_RETRY_AT)
            prefs.remove(KEY_GUARDIAN_COUNTER)
        }
    }

    /** Decodes a stored state, ignoring corrupted values. */
    private fun decode(raw: String): DeviceState? = try {
        AppJson.decodeFromString(DeviceState.serializer(), raw)
    } catch (ignored: Exception) {
        null
    }

    /** Decodes a queued protection report, ignoring corrupted values. */
    private fun decodePending(raw: String?): StoredPendingProtection? {
        if (raw.isNullOrBlank()) return null
        return try {
            val envelope = AppJson.decodeFromString(PendingProtectionEnvelope.serializer(), raw)
            StoredPendingProtection(envelope.generation, envelope.request)
        } catch (ignored: Exception) {
            null
        }
    }

    companion object {
        const val STEP_PERMISSIONS = "permissions"
        const val STEP_DONE = "done"

        private val KEY_STATE = stringPreferencesKey("state_json")
        private val KEY_STATE_SAVED_AT = longPreferencesKey("state_saved_at")
        private val KEY_ONBOARDING = stringPreferencesKey("onboarding_step")

        // Kept next to the cached state so a local pause and its pending report are written in one atomic edit.
        private val KEY_PENDING_PROTECTION = stringPreferencesKey("queue_pending_protection")
        private val KEY_PROTECTION_RETRY_AT = longPreferencesKey("protection_retry_at")
        private val KEY_GUARDIAN_COUNTER = longPreferencesKey("guardian_code_counter")
    }
}
