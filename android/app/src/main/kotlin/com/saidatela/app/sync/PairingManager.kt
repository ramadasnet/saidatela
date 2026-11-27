package net.ramadasnet.saidatela.sync

import android.content.Context
import android.net.Uri
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import net.ramadasnet.saidatela.AppGraph
import net.ramadasnet.saidatela.BuildConfig
import net.ramadasnet.saidatela.R
import net.ramadasnet.saidatela.data.api.ApiException
import net.ramadasnet.saidatela.data.api.DeviceApi
import net.ramadasnet.saidatela.data.model.PairRequest
import net.ramadasnet.saidatela.data.store.SecureStore
import net.ramadasnet.saidatela.data.store.StateStore
import net.ramadasnet.saidatela.service.MonitorService
import net.ramadasnet.saidatela.system.DeviceInfoProvider
import net.ramadasnet.saidatela.work.WorkScheduler

/** Pairing payload parsed from a QR code or deep link: `saidatela://pair?code=XXXXXXXXXX&api=https://...`. */
data class PairingPayload(
    val code: String,
    val apiBaseUrl: String?
)

/** Handles the pairing flow: code validation, POST /api/device/pair, storing the token and starting protection. */
class PairingManager(
    private val context: Context,
    private val api: DeviceApi,
    private val secureStore: SecureStore,
    private val stateStore: StateStore,
    private val deviceInfo: DeviceInfoProvider,
    private val unlinker: Unlinker,
    private val sync: SyncManager
) {

    /** Normalises a manually typed code: uppercase, no spaces. */
    fun normalizeCode(raw: String): String = raw.uppercase().filter { it.isLetterOrDigit() }.take(CODE_LENGTH)

    /** True when the code has the expected length (10 uppercase letters or digits; the server validates the alphabet). */
    fun isValidCode(code: String): Boolean = code.length == CODE_LENGTH && code.all { it.isLetterOrDigit() }

    /** Parses a pairing URI (QR content or deep link). Returns null when it is not a pairing link. */
    fun parsePayload(raw: String?): PairingPayload? {
        if (raw.isNullOrBlank()) return null
        val uri = try {
            Uri.parse(raw.trim())
        } catch (error: Exception) {
            return null
        }
        if (!uri.scheme.equals(BuildConfig.PAIR_SCHEME, ignoreCase = true) || !uri.host.equals("pair", ignoreCase = true)) return null
        val code = uri.getQueryParameter("code")?.let { normalizeCode(it) } ?: return null
        val apiUrl = uri.getQueryParameter("api")?.trim()?.takeIf { it.startsWith("http://") || it.startsWith("https://") }
        return PairingPayload(code = code, apiBaseUrl = apiUrl?.trimEnd('/'))
    }

    /**
     * Pairs the device. `apiBaseUrl` overrides the server origin when present (QR payload). On success the token
     * and state are stored, onboarding starts, the monitor service and periodic work are launched.
     */
    suspend fun pair(code: String, apiBaseUrl: String?): Result<Unit> {
        val normalized = normalizeCode(code)
        if (!isValidCode(normalized)) return Result.failure(IllegalArgumentException(context.getString(R.string.pairing_code_format)))

        val previousBaseUrl = secureStore.apiBaseUrl
        if (!apiBaseUrl.isNullOrBlank()) {
            secureStore.apiBaseUrl = apiBaseUrl
        }

        return try {
            val response = api.pair(
                PairRequest(
                    code = normalized,
                    name = deviceInfo.deviceName,
                    model = deviceInfo.model,
                    osVersion = deviceInfo.osVersion,
                    appVersion = deviceInfo.appVersion,
                    pushToken = fetchPushToken()
                )
            )
            secureStore.deviceToken = response.deviceToken
            stateStore.save(response.state.copy(commands = emptyList()))
            stateStore.setOnboardingStep(StateStore.STEP_PERMISSIONS)
            unlinker.markPaired()

            WorkScheduler.schedule(context)
            MonitorService.start(context)
            AppGraph.scope.launch {
                sync.syncApps(force = true)
                sync.applyState(response.state)
            }
            Result.success(Unit)
        } catch (error: ApiException) {
            secureStore.apiBaseUrl = previousBaseUrl
            val message = when (error.statusCode) {
                403, 404 -> context.getString(R.string.error_invalid_code)
                409 -> context.getString(R.string.error_code_used)
                429 -> context.getString(R.string.error_too_many_attempts)
                else -> error.statusMessage
            }
            Result.failure(IllegalStateException(message))
        } catch (error: Exception) {
            secureStore.apiBaseUrl = previousBaseUrl
            Log.w(TAG, "Pairing request failed: ${error.message}")
            Result.failure(IllegalStateException(context.getString(R.string.error_network)))
        }
    }

    /** Current FCM token, null when Firebase is not configured or unavailable. */
    suspend fun fetchPushToken(): String? {
        if (FirebaseApp.getApps(context).isEmpty()) return null
        return try {
            FirebaseMessaging.getInstance().token.await()
        } catch (error: Exception) {
            Log.d(TAG, "FCM token unavailable: ${error.message}")
            null
        }
    }

    companion object {
        private const val TAG = "PairingManager"
        const val CODE_LENGTH = 10
    }
}
