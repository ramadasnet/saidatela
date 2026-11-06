package net.ramadasnet.saidatela.data.store

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import net.ramadasnet.saidatela.BuildConfig

/**
 * Keystore backed storage for the secrets: device token and API base URL.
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

    /** True when the device has a token. */
    val isPaired: Boolean
        get() = !deviceToken.isNullOrBlank()

    /** Wipes everything (unlink). The API base URL is kept so re-pairing keeps talking to the same server. */
    fun clearAll() {
        val baseUrl = prefs.getString(KEY_API_BASE_URL, null)
        prefs.edit().clear().apply()
        if (baseUrl != null) {
            prefs.edit().putString(KEY_API_BASE_URL, baseUrl).apply()
        }
    }

    companion object {
        private const val FILE_NAME = "saidatela_secure"
        private const val KEY_TOKEN = "device_token"
        private const val KEY_API_BASE_URL = "api_base_url"
    }
}
