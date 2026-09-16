package net.ramadasnet.chapperone.data.store

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import net.ramadasnet.chapperone.BuildConfig

/**
 * Keystore backed storage for the secrets: device token, API base URL and the offline PIN hash.
 * Values are read synchronously because the API client and the accessibility service need them on hot paths.
 */
class SecureStore(context: Context) {

    private val prefs: SharedPreferences = createPrefs(context)

    /** Builds the encrypted preferences, falling back to plain preferences if the Keystore is unusable (very rare). */
    private fun createPrefs(context: Context): SharedPreferences = try {
        val masterKey = MasterKey.Builder(context, MasterKey.DEFAULT_MASTER_KEY_ALIAS)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            FILE_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    } catch (ignored: Exception) {
        context.getSharedPreferences("$FILE_NAME.fallback", Context.MODE_PRIVATE)
    }

    /** Device token received when pairing, null when not paired. */
    var deviceToken: String?
        get() = prefs.getString(KEY_TOKEN, null)
        set(value) = prefs.edit().putString(KEY_TOKEN, value).apply()

    /** Server origin; defaults to the build configuration until a pairing QR provides another one. */
    var apiBaseUrl: String
        get() = prefs.getString(KEY_API_BASE_URL, null) ?: BuildConfig.API_BASE_URL
        set(value) = prefs.edit().putString(KEY_API_BASE_URL, value).apply()

    /** Salted SHA-256 hash of the offline PIN, null when no PIN is configured. */
    var pinHash: String?
        get() = prefs.getString(KEY_PIN_HASH, null)
        set(value) = prefs.edit().putString(KEY_PIN_HASH, value).apply()

    /** Random salt used for the PIN hash. */
    var pinSalt: String?
        get() = prefs.getString(KEY_PIN_SALT, null)
        set(value) = prefs.edit().putString(KEY_PIN_SALT, value).apply()

    /** True when the device has a token. */
    val isPaired: Boolean
        get() = !deviceToken.isNullOrBlank()

    /** True when an offline PIN exists. */
    val hasPin: Boolean
        get() = !pinHash.isNullOrBlank() && !pinSalt.isNullOrBlank()

    /** Stores the PIN hash and its salt together. */
    fun savePin(hash: String, salt: String) {
        prefs.edit().putString(KEY_PIN_HASH, hash).putString(KEY_PIN_SALT, salt).apply()
    }

    /** Removes the PIN. */
    fun clearPin() {
        prefs.edit().remove(KEY_PIN_HASH).remove(KEY_PIN_SALT).apply()
    }

    /** Wipes everything (unlink). The API base URL is kept so re-pairing keeps talking to the same server. */
    fun clearAll() {
        val baseUrl = prefs.getString(KEY_API_BASE_URL, null)
        prefs.edit().clear().apply()
        if (baseUrl != null) {
            prefs.edit().putString(KEY_API_BASE_URL, baseUrl).apply()
        }
    }

    companion object {
        private const val FILE_NAME = "chapperone_secure"
        private const val KEY_TOKEN = "device_token"
        private const val KEY_API_BASE_URL = "api_base_url"
        private const val KEY_PIN_HASH = "pin_hash"
        private const val KEY_PIN_SALT = "pin_salt"
    }
}
