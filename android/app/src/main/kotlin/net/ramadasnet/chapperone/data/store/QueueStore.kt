package net.ramadasnet.chapperone.data.store

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.flow.first
import kotlinx.serialization.builtins.ListSerializer
import net.ramadasnet.chapperone.data.api.AppJson
import net.ramadasnet.chapperone.data.model.DeviceEvent
import net.ramadasnet.chapperone.data.model.ProtectionRequest

/**
 * Offline queues and sync bookkeeping: timeline events waiting to be sent, a pending protection report,
 * the last reported wifi SSID, the installed apps signature and throttling timestamps.
 */
class QueueStore(private val dataStore: DataStore<Preferences>) {

    private val eventsSerializer = ListSerializer(DeviceEvent.serializer())

    /** Appends an event to the offline queue. */
    suspend fun enqueueEvent(event: DeviceEvent) {
        dataStore.edit { prefs ->
            val events = decodeEvents(prefs[KEY_EVENTS]) + event
            prefs[KEY_EVENTS] = AppJson.encodeToString(eventsSerializer, events.takeLast(MAX_EVENTS))
        }
    }

    /** Returns the queued events. */
    suspend fun pendingEvents(): List<DeviceEvent> = decodeEvents(dataStore.data.first()[KEY_EVENTS])

    /** Removes the given events after they were accepted by the server. */
    suspend fun removeEvents(sent: List<DeviceEvent>) {
        dataStore.edit { prefs ->
            val remaining = decodeEvents(prefs[KEY_EVENTS]).filterNot { sent.contains(it) }
            prefs[KEY_EVENTS] = AppJson.encodeToString(eventsSerializer, remaining)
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

    /** Stores (or clears with null) the pending protection report. Only the latest one matters. */
    suspend fun setPendingProtection(request: ProtectionRequest?) {
        dataStore.edit { prefs ->
            if (request == null) {
                prefs.remove(KEY_PENDING_PROTECTION)
            } else {
                prefs[KEY_PENDING_PROTECTION] = AppJson.encodeToString(ProtectionRequest.serializer(), request)
            }
        }
    }

    /** Last wifi SSID reported as a timeline event. */
    suspend fun lastSsid(): String? = dataStore.data.first()[KEY_LAST_SSID]

    /** Remembers the last reported SSID. */
    suspend fun setLastSsid(ssid: String) {
        dataStore.edit { prefs -> prefs[KEY_LAST_SSID] = ssid }
    }

    /** Signature (sorted package list hash) of the last app inventory accepted by the server. */
    suspend fun appsSignature(): String? = dataStore.data.first()[KEY_APPS_SIGNATURE]

    /** Stores the signature and time of the last successful app inventory upload. */
    suspend fun setAppsSignature(signature: String) {
        dataStore.edit { prefs ->
            prefs[KEY_APPS_SIGNATURE] = signature
            prefs[KEY_APPS_SYNCED_AT] = System.currentTimeMillis()
        }
    }

    /** Time of the last successful app inventory upload. */
    suspend fun appsSyncedAt(): Long = dataStore.data.first()[KEY_APPS_SYNCED_AT] ?: 0L

    /** Time of the last location report (throttling of open-app reports). */
    suspend fun lastLocationAt(): Long = dataStore.data.first()[KEY_LOCATION_AT] ?: 0L

    /** Marks a location report. */
    suspend fun setLastLocationAt(at: Long) {
        dataStore.edit { prefs -> prefs[KEY_LOCATION_AT] = at }
    }

    /** FCM token that was last accepted by the server. */
    suspend fun pushedToken(): String? = dataStore.data.first()[KEY_PUSHED_TOKEN]

    /** Remembers the FCM token accepted by the server. */
    suspend fun setPushedToken(token: String) {
        dataStore.edit { prefs -> prefs[KEY_PUSHED_TOKEN] = token }
    }

    /** Wipes the queues (unlink). */
    suspend fun clear() {
        dataStore.edit { prefs ->
            prefs.remove(KEY_EVENTS)
            prefs.remove(KEY_PENDING_PROTECTION)
            prefs.remove(KEY_LAST_SSID)
            prefs.remove(KEY_APPS_SIGNATURE)
            prefs.remove(KEY_APPS_SYNCED_AT)
            prefs.remove(KEY_LOCATION_AT)
            prefs.remove(KEY_PUSHED_TOKEN)
        }
    }

    /** Decodes the stored event list, tolerating corrupted content. */
    private fun decodeEvents(raw: String?): List<DeviceEvent> = if (raw.isNullOrBlank()) {
        emptyList()
    } else {
        try {
            AppJson.decodeFromString(eventsSerializer, raw)
        } catch (ignored: Exception) {
            emptyList()
        }
    }

    companion object {
        private const val MAX_EVENTS = 500

        private val KEY_EVENTS = stringPreferencesKey("queue_events")
        private val KEY_PENDING_PROTECTION = stringPreferencesKey("queue_pending_protection")
        private val KEY_LAST_SSID = stringPreferencesKey("queue_last_ssid")
        private val KEY_APPS_SIGNATURE = stringPreferencesKey("queue_apps_signature")
        private val KEY_APPS_SYNCED_AT = longPreferencesKey("queue_apps_synced_at")
        private val KEY_LOCATION_AT = longPreferencesKey("queue_location_at")
        private val KEY_PUSHED_TOKEN = stringPreferencesKey("queue_pushed_token")
    }
}
