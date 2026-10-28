package net.ramadasnet.saidatela.data.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/** Full device state as returned by GET /api/device/state and every heartbeat. Mirrors docs/device-api.md. */
@Serializable
data class DeviceState(
    val revision: String = "",
    val serverTime: String = "",
    val timezone: String = "UTC",
    val device: DeviceInfo = DeviceInfo(),
    val protection: ProtectionState = ProtectionState(),
    /** False when the family plan does not cover this device: enforce nothing at all. */
    val restricted: Boolean = true,
    val allowance: Allowance = Allowance(),
    val window: TimeWindow? = null,
    val config: DeviceConfig = DeviceConfig(),
    val commands: List<DeviceCommand> = emptyList(),
    /** ISO instant until which app blocks, schedules and the store block are lifted. Settings stays blocked. Null when inactive. */
    val allowAllAppsUntil: String? = null
)

/** Identity of the device and the child it belongs to. */
@Serializable
data class DeviceInfo(
    val id: String = "",
    val name: String = "",
    val platform: String = "android",
    val childId: String = "",
    val childName: String = ""
)

/** Server side view of the protection status. */
@Serializable
data class ProtectionState(
    val active: Boolean = true,
    val disabledAt: String? = null,
    val disabledBy: String? = null,
    val reactivateAt: String? = null
)

/** Effective allowance for today in the family timezone (holiday aware). */
@Serializable
data class Allowance(
    val date: String = "",
    val dailyLimitSeconds: Int? = null,
    val extraSeconds: Int = 0,
    val usedSeconds: Int = 0,
    val remainingSeconds: Int? = null,
    val holiday: Boolean = false
)

/** Allowed time of day window, both values are HH:MM in the family timezone. */
@Serializable
data class TimeWindow(
    val start: String,
    val end: String
)

/** Weekly configuration used for offline enforcement. */
@Serializable
data class DeviceConfig(
    val dailyLimitMinutes: Map<String, Int?> = emptyMap(),
    val windows: Map<String, TimeWindow?> = emptyMap(),
    val holiday: HolidayConfig? = null,
    val apps: List<AppPolicy> = emptyList(),
    val system: SystemPolicy = SystemPolicy(),
    val nextDns: NextDnsConfig? = null,
    val schedules: List<Schedule> = emptyList(),
    /** Server-configured choices displayed by the extra-time request control. */
    val extraTimePresets: List<Int> = emptyList()
)

/** Holiday mode: a date range with its own allowance and window. */
@Serializable
data class HolidayConfig(
    val enabled: Boolean = false,
    val startDate: String? = null,
    val endDate: String? = null,
    val dailyLimitMinutes: Int? = null,
    val window: TimeWindow? = null
)

/** Per app policy, only non default policies are listed. */
@Serializable
data class AppPolicy(
    val appId: String,
    val policy: String
) {
    companion object {
        const val ALLOW_ALWAYS = "allow_always"
        const val BLOCK = "block"
    }
}

/** System app blocks. */
@Serializable
data class SystemPolicy(
    val settingsBlocked: Boolean = false,
    val storeBlocked: Boolean = false
)

/** NextDNS integration configuration. */
@Serializable
data class NextDnsConfig(
    val enabled: Boolean = false,
    val code: String? = null
)

/** Schedule: on the given weekdays between start and end, either block everything or allow only some apps. */
@Serializable
data class Schedule(
    val id: String,
    val name: String = "",
    val days: List<String> = emptyList(),
    val start: String,
    val end: String,
    val action: String,
    val apps: List<String> = emptyList()
) {
    companion object {
        const val ALLOW_ONLY = "allow_only"
        const val BLOCK_ALL = "block_all"
    }
}

/** Pending command for this device. */
@Serializable
data class DeviceCommand(
    val id: String,
    val type: String,
    val payload: JsonObject = JsonObject(emptyMap()),
    val createdAt: String = ""
) {
    companion object {
        const val LOCATE = "locate"
        const val SYNC = "sync"
        const val EXTRA_TIME = "extra_time"
        const val REACTIVATE = "reactivate"
    }
}
