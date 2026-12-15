package com.saidatela.app.data.store

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import com.saidatela.app.data.api.AppJson

/** Local usage counters for the current family day, plus the once-per-day notification flags. */
class UsageStore(private val dataStore: DataStore<Preferences>) {
    private val appMillisSerializer = MapSerializer(String.serializer(), Long.serializer())

    /** Snapshot of the usage counters. */
    data class Usage(
        val date: String,
        val usedSeconds: Int,
        val localUsedAtSync: Int,
        val serverUsedAtSync: Int
    )

    /** Usage counters as a flow (for the UI). */
    val usage: Flow<Usage> = dataStore.data.map { prefs -> toUsage(prefs) }

    /** Reads the usage counters. */
    suspend fun read(): Usage = toUsage(dataStore.data.first())

    suspend fun appMillis(date: String): Map<String, Long> {
        val prefs = dataStore.data.first()
        if (prefs[KEY_DATE] != date) return emptyMap()
        val raw = prefs[KEY_APPS] ?: return emptyMap()
        return try {
            AppJson.decodeFromString(appMillisSerializer, raw)
        } catch (ignored: Exception) {
            emptyMap()
        }
    }

    suspend fun clearAppMillis() {
        dataStore.edit { it.remove(KEY_APPS) }
    }

    /**
     * Sets the counted seconds for `date`. When the date changes (family midnight) the counters restart from zero
     * and the sync anchors are reset.
     */
    suspend fun setUsedSeconds(date: String, usedSeconds: Int, appMillis: Map<String, Long>? = null) {
        dataStore.edit { prefs ->
            val storedDate = prefs[KEY_DATE]
            if (storedDate != date) {
                prefs[KEY_DATE] = date
                prefs[KEY_LOCAL_AT_SYNC] = 0
                prefs[KEY_SERVER_AT_SYNC] = 0
                prefs.remove(KEY_APPS)
            }
            prefs[KEY_USED] = usedSeconds
            if (appMillis != null) prefs[KEY_APPS] = AppJson.encodeToString(appMillisSerializer, appMillis)
        }
    }

    /** Records the anchors after a successful heartbeat: local count and server total at that moment. */
    suspend fun markSynced(date: String, localUsed: Int, serverUsed: Int) {
        dataStore.edit { prefs ->
            if (prefs[KEY_DATE] == date) {
                prefs[KEY_LOCAL_AT_SYNC] = localUsed
                prefs[KEY_SERVER_AT_SYNC] = serverUsed
            }
        }
    }

    /** Returns true the first time a notification flag is set for the given date. */
    suspend fun markNotified(date: String, flag: String): Boolean {
        val key = "$date:$flag"
        if (dataStore.data.first()[KEY_NOTIFIED]?.contains(key) == true) return false
        var added = false
        dataStore.edit { prefs ->
            val flags = prefs[KEY_NOTIFIED] ?: emptySet()
            if (!flags.contains(key)) {
                added = true
                // Keep only the flags of the current date to avoid unbounded growth.
                prefs[KEY_NOTIFIED] = flags.filter { it.startsWith("$date:") }.toSet() + key
            }
        }
        return added
    }

    /** Removes everything (unlink). */
    suspend fun clear() {
        dataStore.edit { prefs ->
            prefs.remove(KEY_DATE)
            prefs.remove(KEY_USED)
            prefs.remove(KEY_LOCAL_AT_SYNC)
            prefs.remove(KEY_SERVER_AT_SYNC)
            prefs.remove(KEY_NOTIFIED)
            prefs.remove(KEY_APPS)
        }
    }

    /** Maps preferences to a Usage snapshot. */
    private fun toUsage(prefs: Preferences): Usage = Usage(
        date = prefs[KEY_DATE] ?: "",
        usedSeconds = prefs[KEY_USED] ?: 0,
        localUsedAtSync = prefs[KEY_LOCAL_AT_SYNC] ?: 0,
        serverUsedAtSync = prefs[KEY_SERVER_AT_SYNC] ?: 0
    )

    companion object {
        const val FLAG_ALLOWANCE_15 = "allowance15"
        const val FLAG_ALLOWANCE_5 = "allowance5"
        const val FLAG_WINDOW_15 = "window15"
        const val FLAG_WINDOW_5 = "window5"

        private val KEY_DATE = stringPreferencesKey("usage_date")
        private val KEY_USED = intPreferencesKey("usage_used_seconds")
        private val KEY_APPS = stringPreferencesKey("usage_app_millis")
        private val KEY_LOCAL_AT_SYNC = intPreferencesKey("usage_local_at_sync")
        private val KEY_SERVER_AT_SYNC = intPreferencesKey("usage_server_at_sync")
        private val KEY_NOTIFIED = stringSetPreferencesKey("usage_notified_flags")
    }
}
