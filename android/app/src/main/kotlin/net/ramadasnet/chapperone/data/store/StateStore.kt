package net.ramadasnet.chapperone.data.store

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
import net.ramadasnet.chapperone.data.api.AppJson
import net.ramadasnet.chapperone.data.model.DeviceState
import net.ramadasnet.chapperone.data.model.ProtectionState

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

    /** Updates only the protection part of the cached state (local PIN deactivation / reactivation). */
    suspend fun updateProtection(protection: ProtectionState) {
        val existing = read() ?: return
        save(existing.copy(protection = protection))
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
    }
}
