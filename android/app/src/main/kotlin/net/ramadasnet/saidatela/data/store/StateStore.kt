package net.ramadasnet.saidatela.data.store

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import net.ramadasnet.saidatela.data.api.AppJson
import net.ramadasnet.saidatela.data.model.DeviceState
import net.ramadasnet.saidatela.data.model.ProtectionRequest
import net.ramadasnet.saidatela.data.model.ProtectionState

/**
 * Persists the last device state received from the server plus the onboarding progress.
 * The state is also kept in memory (`state`) so enforcement can read it synchronously.
 */
class StateStore(
    private val dataStore: DataStore<Preferences>,
    scope: CoroutineScope
) {
    /** Latest known device state, null until the first state is stored. Eagerly loaded from disk. */
    val state: StateFlow<DeviceState?> = dataStore.data
        .map { prefs -> prefs[KEY_STATE]?.let { decode(it) } }
        .stateIn(scope, SharingStarted.Eagerly, null)

    /** Onboarding step as a flow. */
    val onboardingStep: Flow<String> = dataStore.data.map { prefs -> prefs[KEY_ONBOARDING] ?: STEP_PERMISSIONS }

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

    /** Updates only the protection part of the cached state (local PIN deactivation / reactivation). */
    suspend fun updateProtection(protection: ProtectionState) {
        val existing = read() ?: return
        save(existing.copy(protection = protection))
    }

    /**
     * Applies a local protection change (PIN pause / resume) together with its pending server report in one atomic
     * write. Writing both together makes the pause + pending flag atomic w.r.t. [saveServerState]: a concurrent
     * heartbeat can never replace the pause with the older server state before the report exists.
     */
    suspend fun applyLocalProtection(protection: ProtectionState, pending: ProtectionRequest) {
        dataStore.edit { prefs ->
            val existing = prefs[KEY_STATE]?.let { decode(it) }
            if (existing != null) {
                prefs[KEY_STATE] = AppJson.encodeToString(DeviceState.serializer(), existing.copy(protection = protection))
                prefs[KEY_STATE_SAVED_AT] = System.currentTimeMillis()
            }
            prefs[KEY_PENDING_PROTECTION] = AppJson.encodeToString(ProtectionRequest.serializer(), pending)
        }
    }

    /** Pending POST /api/device/protection body that could not be delivered yet. */
    suspend fun pendingProtection(): ProtectionRequest? = dataStore.data.first()[KEY_PENDING_PROTECTION]?.let {
        try {
            AppJson.decodeFromString(ProtectionRequest.serializer(), it)
        } catch (ignored: Exception) {
            null
        }
    }

    /** Removes the pending protection report after the server accepted it. */
    suspend fun clearPendingProtection() {
        dataStore.edit { prefs -> prefs.remove(KEY_PENDING_PROTECTION) }
    }

    /**
     * Removes the pending protection report only when it is still the one that was sent. A parent pausing or
     * resuming protection while the report is in flight replaces the stored report, and that newer report must
     * survive instead of being deleted unsent.
     */
    suspend fun clearPendingProtectionIf(sent: ProtectionRequest) {
        dataStore.edit { prefs ->
            val current = prefs[KEY_PENDING_PROTECTION]?.let {
                try {
                    AppJson.decodeFromString(ProtectionRequest.serializer(), it)
                } catch (ignored: Exception) {
                    null
                }
            }
            if (current == sent) {
                prefs.remove(KEY_PENDING_PROTECTION)
            }
        }
    }

    /** Reads the current onboarding step. */
    suspend fun readOnboardingStep(): String = dataStore.data.first()[KEY_ONBOARDING] ?: STEP_PERMISSIONS

    /** Moves the onboarding to another step. */
    suspend fun setOnboardingStep(step: String) {
        dataStore.edit { prefs -> prefs[KEY_ONBOARDING] = step }
    }

    /** Timestamp of the last successful sync with the server. */
    suspend fun lastSyncAt(): Long = dataStore.data.first()[KEY_STATE_SAVED_AT] ?: 0L

    /** Removes the state and onboarding progress (unlink). */
    suspend fun clear() {
        dataStore.edit { prefs ->
            prefs.remove(KEY_STATE)
            prefs.remove(KEY_STATE_SAVED_AT)
            prefs.remove(KEY_ONBOARDING)
            prefs.remove(KEY_PENDING_PROTECTION)
        }
    }

    /** Decodes a stored state, ignoring corrupted values. */
    private fun decode(raw: String): DeviceState? = try {
        AppJson.decodeFromString(DeviceState.serializer(), raw)
    } catch (ignored: Exception) {
        null
    }

    companion object {
        const val STEP_PERMISSIONS = "permissions"
        const val STEP_PIN = "pin"
        const val STEP_DONE = "done"

        private val KEY_STATE = stringPreferencesKey("state_json")
        private val KEY_STATE_SAVED_AT = longPreferencesKey("state_saved_at")
        private val KEY_ONBOARDING = stringPreferencesKey("onboarding_step")

        // Kept next to the cached state so a local pause and its pending report are written in one atomic edit.
        private val KEY_PENDING_PROTECTION = stringPreferencesKey("queue_pending_protection")
    }
}
