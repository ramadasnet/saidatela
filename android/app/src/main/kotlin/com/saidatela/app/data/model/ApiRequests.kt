package com.saidatela.app.data.model

import kotlinx.serialization.Serializable

/** Body of POST /api/device/pair. */
@Serializable
data class PairRequest(
    val code: String,
    val platform: String = "android",
    val name: String,
    val model: String,
    val osVersion: String,
    val appVersion: String,
    val pushToken: String? = null
)

/** Response of POST /api/device/pair. */
@Serializable
data class PairResponse(
    val deviceToken: String,
    val state: DeviceState
)

/** Body of POST /api/device/heartbeat. */
@Serializable
data class HeartbeatRequest(
    val date: String,
    val usedSecondsToday: Int,
    val foregroundApp: String? = null,
    val batteryLevel: Int? = null,
    val network: NetworkInfo? = null,
    val vpn: VpnInfo? = null,
    val protection: ProtectionReport? = null,
    val appVersion: String? = null,
    val osVersion: String? = null,
    val missingPermissions: List<String>? = null,
    val dnsMode: String? = null,
    val appUsage: List<AppUsageEntry>? = null,
    val appUsageChildId: String? = null
)

@Serializable
data class AppUsageEntry(val appId: String, val usedSeconds: Int)

/** Network description in the heartbeat. */
@Serializable
data class NetworkInfo(
    val type: String,
    val ssid: String? = null,
    val wifiAwaySince: Long? = null
)

/** VPN description in the heartbeat. */
@Serializable
data class VpnInfo(
    val active: Boolean,
    val name: String? = null
)

/** Local protection view sent in the heartbeat. */
@Serializable
data class ProtectionReport(
    val active: Boolean,
    val reactivateAt: String? = null
)

/** Timeline event, see POST /api/device/events. */
@Serializable
data class DeviceEvent(
    val type: String,
    val at: String,
    val data: Map<String, String?> = emptyMap()
) {
    companion object {
        const val WIFI_CONNECTED = "wifi_connected"
        const val VPN_CONNECTED = "vpn_connected"
        const val PROTECTION_DISABLED = "protection_disabled"
        const val PROTECTION_ENABLED = "protection_enabled"
        const val APP_USED = "app_used"
        const val SETTING_CHANGED = "setting_changed"
    }
}

/** Body of POST /api/device/events. */
@Serializable
data class EventsRequest(
    val events: List<DeviceEvent>
)

/** Response of POST /api/device/events. */
@Serializable
data class EventsResponse(
    val accepted: Int = 0
)

/** One installed app in PUT /api/device/apps. */
@Serializable
data class InstalledApp(
    val appId: String,
    val name: String,
    val version: String? = null
)

/** Body of PUT /api/device/apps. */
@Serializable
data class AppsRequest(
    val apps: List<InstalledApp>
)

/** Response of PUT /api/device/apps. */
@Serializable
data class AppsResponse(
    val count: Int = 0,
    val installed: List<String> = emptyList()
)

/** Body of POST /api/device/location. */
@Serializable
data class LocationRequest(
    val latitude: Double,
    val longitude: Double,
    val accuracyMeters: Double? = null,
    val at: String,
    val trigger: String = "manual",
    val address: String? = null
)

/** Body of POST /api/device/push-token. */
@Serializable
data class PushTokenRequest(
    val token: String,
    val provider: String = "fcm"
)

/** Body of POST /api/device/protection (guardian code pause and re-enabling). */
@Serializable
data class ProtectionRequest(
    val active: Boolean,
    val method: String,
    val reactivateAfterMinutes: Int? = null
)

/** Response of POST /api/device/protection. */
@Serializable
data class ProtectionResponse(
    val protection: ProtectionState
)

/** Body of POST /api/device/commands/{id}/ack. */
@Serializable
data class CommandAckRequest(
    val result: String,
    val error: String? = null
)

/** A command acknowledgement waiting for delivery (persisted so a lost ack is retried instead of dropped). */
@Serializable
data class PendingCommandAck(
    val commandId: String,
    val result: String,
    val error: String? = null
)

/** Body of POST /api/device/time-request (extra-time request from the block screen). */
@Serializable
data class TimeRequestBody(
    val minutes: Int
)

/** An extra-time request, see docs/device-api.md "Extra-time requests". */
@Serializable
data class TimeRequest(
    val id: String = "",
    val childId: String = "",
    val deviceId: String = "",
    val date: String = "",
    val minutes: Int = 0,
    val status: String = "pending",
    val createdAt: String? = null,
    val decidedAt: String? = null
)

/** Response of GET /api/device/time-requests/current. */
@Serializable
data class CurrentTimeRequestResponse(
    val request: TimeRequest? = null
)

/** Generic `{"ok": true}` response. */
@Serializable
data class OkResponse(
    val ok: Boolean = true,
    /** Set by POST /api/device/location when an automatic fix was dropped by the server policy. */
    val ignored: Boolean = false,
    val reason: String? = null
)

/** Error body returned by the server. `message` is localized per Accept-Language, `statusMessage` is English. */
@Serializable
data class ApiErrorBody(
    val statusCode: Int = 0,
    val statusMessage: String = "",
    val message: String? = null
)
