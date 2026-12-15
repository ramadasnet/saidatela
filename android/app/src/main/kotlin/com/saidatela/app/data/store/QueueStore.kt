package com.saidatela.app.data.store

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.doublePreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.flow.first
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import com.saidatela.app.data.api.AppJson
import com.saidatela.app.data.model.DeviceEvent
import com.saidatela.app.data.model.PendingCommandAck
import com.saidatela.app.system.DeviceSettingsReader

/**
 * Offline queues and sync bookkeeping: timeline events and command acknowledgements waiting to be sent, the last
 * reported wifi SSID, already handled command ids, the installed apps signature and location guard timestamps.
 */
class QueueStore(private val dataStore: DataStore<Preferences>) {

    private val eventsSerializer = ListSerializer(DeviceEvent.serializer())
    private val acksSerializer = ListSerializer(PendingCommandAck.serializer())
    private val idsSerializer = ListSerializer(String.serializer())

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

    /** Appends a command acknowledgement to the delivery queue (retried until the server accepts it). */
    suspend fun enqueueAck(ack: PendingCommandAck) {
        dataStore.edit { prefs ->
            val acks = decodeAcks(prefs[KEY_ACKS]).filterNot { it.commandId == ack.commandId } + ack
            prefs[KEY_ACKS] = AppJson.encodeToString(acksSerializer, acks.takeLast(MAX_ACKS))
        }
    }

    /** Returns the command acknowledgements waiting for delivery. */
    suspend fun pendingAcks(): List<PendingCommandAck> = decodeAcks(dataStore.data.first()[KEY_ACKS])

    /** Removes the acknowledgement of a command after the server accepted it (or rejected it for good). */
    suspend fun removeAck(commandId: String) {
        dataStore.edit { prefs ->
            prefs[KEY_ACKS] = AppJson.encodeToString(acksSerializer, decodeAcks(prefs[KEY_ACKS]).filterNot { it.commandId == commandId })
        }
    }

    /** Whether a command's effects already ran (a re-sent command is only re-acknowledged). */
    suspend fun isCommandHandled(commandId: String): Boolean {
        val handled = decodeIds(dataStore.data.first()[KEY_HANDLED_COMMANDS])
        return handled.contains(commandId)
    }

    /**
     * Marks a command as executed. Returns true only the first time, so a command the server re-sends (because the
     * acknowledgement was lost) gets acknowledged again without repeating its effects.
     */
    suspend fun markCommandHandled(commandId: String): Boolean {
        var firstTime = false
        dataStore.edit { prefs ->
            val handled = decodeIds(prefs[KEY_HANDLED_COMMANDS])
            if (!handled.contains(commandId)) {
                firstTime = true
                prefs[KEY_HANDLED_COMMANDS] = AppJson.encodeToString(idsSerializer, (handled + commandId).takeLast(MAX_HANDLED_COMMANDS))
            }
        }
        return firstTime
    }

    /** Last wifi SSID reported as a timeline event. */
    suspend fun lastSsid(): String? = dataStore.data.first()[KEY_LAST_SSID]

    /** Remembers the last reported SSID. */
    suspend fun setLastSsid(ssid: String) {
        dataStore.edit { prefs -> prefs[KEY_LAST_SSID] = ssid }
    }

    /** Forgets the last reported SSID after Wi-Fi is lost, so reconnecting to the same network is reported again. */
    suspend fun clearLastSsid() {
        dataStore.edit { prefs -> prefs.remove(KEY_LAST_SSID) }
    }

    /** Last known on / off state of a device setting (see DeviceSettingsReader), null before the first read. */
    suspend fun deviceSetting(setting: String): Boolean? = dataStore.data.first()[deviceSettingKey(setting)]

    /** Remembers the state of a device setting. */
    suspend fun setDeviceSetting(setting: String, on: Boolean) {
        dataStore.edit { prefs -> prefs[deviceSettingKey(setting)] = on }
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

    /**
     * Movement baseline for client-side guarding: the last accepted position (automatic or manual). `at` is only
     * the time of the last accepted automatic report, and is 0 when there was none.
     */
    suspend fun lastAutoLocation(): AutoLocationFix? {
        val prefs = dataStore.data.first()
        val at = prefs[KEY_AUTO_LOCATION_AT] ?: return null
        val latitude = prefs[KEY_AUTO_LOCATION_LAT] ?: return null
        val longitude = prefs[KEY_AUTO_LOCATION_LON] ?: return null
        return AutoLocationFix(at, latitude, longitude, prefs[KEY_AUTO_LOCATION_ACCURACY] ?: 0.0)
    }

    /** Persists the baseline after the server accepted the report. */
    suspend fun setLastAutoLocation(fix: AutoLocationFix) {
        dataStore.edit { prefs ->
            prefs[KEY_AUTO_LOCATION_AT] = fix.at
            prefs[KEY_AUTO_LOCATION_LAT] = fix.latitude
            prefs[KEY_AUTO_LOCATION_LON] = fix.longitude
            prefs[KEY_AUTO_LOCATION_ACCURACY] = fix.accuracyMeters
        }
    }

    /** FCM token that was last accepted by the server. */
    suspend fun pushedToken(): String? = dataStore.data.first()[KEY_PUSHED_TOKEN]

    /** Remembers the FCM token accepted by the server. */
    suspend fun setPushedToken(token: String) {
        dataStore.edit { prefs -> prefs[KEY_PUSHED_TOKEN] = token }
    }

    /** Earliest time queued command acks may be sent again (0 when there is no backoff). Survives process death. */
    suspend fun ackRetryAt(): Long = dataStore.data.first()[KEY_ACK_RETRY_AT] ?: 0L

    /** Persists the ack backoff. `0` clears it. */
    suspend fun setAckRetryAt(at: Long) {
        dataStore.edit { prefs ->
            if (at <= 0L) prefs.remove(KEY_ACK_RETRY_AT) else prefs[KEY_ACK_RETRY_AT] = at
        }
    }

    /** Wipes the queues (unlink). */
    suspend fun clear() {
        dataStore.edit { prefs ->
            prefs.remove(KEY_EVENTS)
            prefs.remove(KEY_ACKS)
            prefs.remove(KEY_HANDLED_COMMANDS)
            prefs.remove(KEY_LAST_SSID)
            prefs.remove(KEY_APPS_SIGNATURE)
            prefs.remove(KEY_APPS_SYNCED_AT)
            prefs.remove(KEY_AUTO_LOCATION_AT)
            prefs.remove(KEY_AUTO_LOCATION_LAT)
            prefs.remove(KEY_AUTO_LOCATION_LON)
            prefs.remove(KEY_AUTO_LOCATION_ACCURACY)
            prefs.remove(KEY_PUSHED_TOKEN)
            prefs.remove(KEY_ACK_RETRY_AT)
            DeviceSettingsReader.ALL.forEach { prefs.remove(deviceSettingKey(it)) }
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

    /** Decodes the stored ack list, tolerating corrupted content. */
    private fun decodeAcks(raw: String?): List<PendingCommandAck> = if (raw.isNullOrBlank()) {
        emptyList()
    } else {
        try {
            AppJson.decodeFromString(acksSerializer, raw)
        } catch (ignored: Exception) {
            emptyList()
        }
    }

    /** Decodes the stored handled command id list, tolerating corrupted content. */
    private fun decodeIds(raw: String?): List<String> = if (raw.isNullOrBlank()) {
        emptyList()
    } else {
        try {
            AppJson.decodeFromString(idsSerializer, raw)
        } catch (ignored: Exception) {
            emptyList()
        }
    }

    companion object {
        private const val MAX_EVENTS = 500
        private const val MAX_ACKS = 100
        private const val MAX_HANDLED_COMMANDS = 100

        private val KEY_EVENTS = stringPreferencesKey("queue_events")
        private val KEY_ACKS = stringPreferencesKey("queue_command_acks")
        private val KEY_HANDLED_COMMANDS = stringPreferencesKey("queue_handled_commands")
        private val KEY_LAST_SSID = stringPreferencesKey("queue_last_ssid")
        private fun deviceSettingKey(setting: String) = booleanPreferencesKey("queue_device_setting_$setting")
        private val KEY_APPS_SIGNATURE = stringPreferencesKey("queue_apps_signature")
        private val KEY_APPS_SYNCED_AT = longPreferencesKey("queue_apps_synced_at")
        private val KEY_AUTO_LOCATION_AT = longPreferencesKey("queue_auto_location_at")
        private val KEY_AUTO_LOCATION_LAT = doublePreferencesKey("queue_auto_location_lat")
        private val KEY_AUTO_LOCATION_LON = doublePreferencesKey("queue_auto_location_lon")
        private val KEY_AUTO_LOCATION_ACCURACY = doublePreferencesKey("queue_auto_location_accuracy")
        private val KEY_PUSHED_TOKEN = stringPreferencesKey("queue_pushed_token")
        private val KEY_ACK_RETRY_AT = longPreferencesKey("queue_ack_retry_at")
    }
}

/** A location fix persisted for the automatic reporting guard. */
data class AutoLocationFix(val at: Long, val latitude: Double, val longitude: Double, val accuracyMeters: Double)
