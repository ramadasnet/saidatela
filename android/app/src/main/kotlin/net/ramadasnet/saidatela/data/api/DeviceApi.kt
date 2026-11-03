package net.ramadasnet.saidatela.data.api

import java.io.IOException
import java.util.Locale
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import net.ramadasnet.saidatela.data.model.ApiErrorBody
import net.ramadasnet.saidatela.data.model.AppsRequest
import net.ramadasnet.saidatela.data.model.AppsResponse
import net.ramadasnet.saidatela.data.model.CommandAckRequest
import net.ramadasnet.saidatela.data.model.CurrentTimeRequestResponse
import net.ramadasnet.saidatela.data.model.DeactivateRequest
import net.ramadasnet.saidatela.data.model.DeviceState
import net.ramadasnet.saidatela.data.model.EventsRequest
import net.ramadasnet.saidatela.data.model.EventsResponse
import net.ramadasnet.saidatela.data.model.HeartbeatRequest
import net.ramadasnet.saidatela.data.model.LocationRequest
import net.ramadasnet.saidatela.data.model.OkResponse
import net.ramadasnet.saidatela.data.model.PairRequest
import net.ramadasnet.saidatela.data.model.PairResponse
import net.ramadasnet.saidatela.data.model.ProtectionRequest
import net.ramadasnet.saidatela.data.model.ProtectionResponse
import net.ramadasnet.saidatela.data.model.PushTokenRequest
import net.ramadasnet.saidatela.data.model.TimeRequest
import net.ramadasnet.saidatela.data.model.TimeRequestBody
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/**
 * HTTP client for the Saidatela device API (docs/device-api.md).
 * `baseUrlProvider` and `tokenProvider` are read on every call so the values can change after pairing.
 */
class DeviceApi(
    private val baseUrlProvider: () -> String,
    private val tokenProvider: () -> String?,
    private val appVersionProvider: (() -> String)? = null,
    private val osVersionProvider: (() -> String)? = null,
    client: OkHttpClient? = null
) {
    private val json = AppJson
    private val mediaType = "application/json; charset=utf-8".toMediaType()
    private val http: OkHttpClient = client ?: OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    /** POST /api/device/pair: exchanges the pairing code for a device token and the initial state. */
    suspend fun pair(request: PairRequest): PairResponse = call("POST", "/api/device/pair", request, PairRequest.serializer(), PairResponse.serializer(), authenticated = false)

    /** GET /api/device/state: fetches the current state. */
    suspend fun getState(): DeviceState = call<Unit, DeviceState>("GET", "/api/device/state", null, null, DeviceState.serializer())

    /** POST /api/device/heartbeat: reports usage and receives the full state. */
    suspend fun heartbeat(request: HeartbeatRequest): DeviceState = call("POST", "/api/device/heartbeat", request, HeartbeatRequest.serializer(), DeviceState.serializer())

    /** POST /api/device/events: batch of timeline events. */
    suspend fun sendEvents(request: EventsRequest): EventsResponse = call("POST", "/api/device/events", request, EventsRequest.serializer(), EventsResponse.serializer())

    /** PUT /api/device/apps: full replacement of the installed apps list. */
    suspend fun putApps(request: AppsRequest): AppsResponse = call("PUT", "/api/device/apps", request, AppsRequest.serializer(), AppsResponse.serializer())

    /** POST /api/device/location: reports the current position. */
    suspend fun sendLocation(request: LocationRequest): OkResponse = call("POST", "/api/device/location", request, LocationRequest.serializer(), OkResponse.serializer())

    /** POST /api/device/push-token: registers the FCM token. */
    suspend fun sendPushToken(request: PushTokenRequest): OkResponse = call("POST", "/api/device/push-token", request, PushTokenRequest.serializer(), OkResponse.serializer())

    /** POST /api/device/deactivate: pauses protection with an online code. */
    suspend fun deactivate(request: DeactivateRequest): ProtectionResponse = call("POST", "/api/device/deactivate", request, DeactivateRequest.serializer(), ProtectionResponse.serializer())

    /** POST /api/device/protection: reports a PIN deactivation or a re-activation. */
    suspend fun reportProtection(request: ProtectionRequest): ProtectionResponse = call("POST", "/api/device/protection", request, ProtectionRequest.serializer(), ProtectionResponse.serializer())

    /** POST /api/device/commands/{id}/ack: acknowledges a handled command. */
    suspend fun ackCommand(commandId: String, request: CommandAckRequest): OkResponse = call("POST", "/api/device/commands/$commandId/ack", request, CommandAckRequest.serializer(), OkResponse.serializer())

    /** POST /api/device/time-request: asks the parents for more time (block screen, allowance exhausted). */
    suspend fun requestTime(request: TimeRequestBody): TimeRequest = call("POST", "/api/device/time-request", request, TimeRequestBody.serializer(), TimeRequest.serializer())

    /** GET /api/device/time-requests/current: latest extra-time request of today, if any. */
    suspend fun currentTimeRequest(): TimeRequest? = call<Unit, CurrentTimeRequestResponse>("GET", "/api/device/time-requests/current", null, null, CurrentTimeRequestResponse.serializer()).request

    /** Executes a JSON request and decodes the response, converting HTTP errors into ApiException. */
    private suspend fun <Req, Res> call(method: String, path: String, body: Req?, requestSerializer: KSerializer<Req>?, responseSerializer: KSerializer<Res>, authenticated: Boolean = true): Res = withContext(Dispatchers.IO) {
        val base = baseUrlProvider().trimEnd('/')
        // The server localizes error messages; the default locale follows the per-app language on Android 13+.
        val builder = Request.Builder().url(base + path).header("Accept", "application/json").header("Accept-Language", Locale.getDefault().toLanguageTag())
        appVersionProvider?.invoke()?.let { builder.header("X-App-Version", it) }
        osVersionProvider?.invoke()?.let { builder.header("X-OS-Version", it) }

        if (authenticated) {
            val token = tokenProvider() ?: throw ApiException(401, "Device is not paired")
            builder.header("Authorization", "Bearer $token")
        }

        val requestBody = if (body != null && requestSerializer != null) {
            json.encodeToString(requestSerializer, body).toRequestBody(mediaType)
        } else if (method != "GET") {
            "{}".toRequestBody(mediaType)
        } else {
            null
        }
        builder.method(method, requestBody)

        http.newCall(builder.build()).execute().use { response ->
            val text = response.body?.string() ?: ""
            if (!response.isSuccessful) {
                throw toApiException(response.code, text, response.header("Retry-After"))
            }
            if (text.isBlank()) {
                // Endpoints always return JSON, but tolerate an empty body by decoding an empty object.
                json.decodeFromString(responseSerializer, "{}")
            } else {
                json.decodeFromString(responseSerializer, text)
            }
        }
    }

    /** Builds an ApiException from an error response body, preferring the localized `message`. */
    private fun toApiException(code: Int, text: String, retryAfter: String?): ApiException {
        val message = try {
            val body = json.decodeFromString(ApiErrorBody.serializer(), text)
            body.message?.takeIf { it.isNotBlank() } ?: body.statusMessage.ifBlank { "HTTP $code" }
        } catch (ignored: Exception) {
            "HTTP $code"
        }
        return ApiException(code, message, retryAfter?.toIntOrNull())
    }

    companion object {
        /** True when the failure is a connectivity problem rather than a server rejection. */
        fun isNetworkError(error: Throwable): Boolean = error is IOException && error !is ApiException
    }
}
