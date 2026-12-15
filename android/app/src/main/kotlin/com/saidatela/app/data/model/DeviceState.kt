package com.saidatela.app.data.model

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
    val allowAllAppsUntil: String? = null,
    /** Manual block by the guardians: blocks the whole device while `forceBlockedUntil` is null or still ahead. */
    val forceBlocked: Boolean = false,
    /** ISO instant when the manual block lifts on its own (the next planned schedule). Null until manually unblocked. */
    val forceBlockedUntil: String? = null,
    /** Parameters to verify guardian codes offline. Null until the server sent them (older cached states). */
    val guardianCode: GuardianCodeConfig? = null,
    /** Live time bonus counters of the child (all devices). Null when the child has no bonuses or in older cached states. */
    val bonuses: BonusStatus? = null
)

/** Time bonuses the guardians configured, see docs/device-api.md "Time bonuses". */
@Serializable
data class BonusConfig(
    val count: Int = 0,
    /** "week" or "month". */
    val period: String = PERIOD_MONTH,
    val minutes: Int = 0,
    val maxPerDay: Int = 0,
    /** False when the guardians turned off "Ask for more time" while bonuses are on. */
    val timeRequests: Boolean = true
) {
    companion object {
        const val PERIOD_WEEK = "week"
        const val PERIOD_MONTH = "month"
    }
}

/** Time bonus configuration plus the counters of the current week or month (server authoritative). */
@Serializable
data class BonusStatus(
    val count: Int = 0,
    val period: String = BonusConfig.PERIOD_MONTH,
    val minutes: Int = 0,
    val maxPerDay: Int = 0,
    val periodStart: String = "",
    val periodEnd: String = "",
    val usedInPeriod: Int = 0,
    val usedToday: Int = 0,
    val remaining: Int = 0,
    val availableToday: Int = 0,
    /** False when the guardians turned off "Ask for more time" while bonuses are on. */
    val timeRequests: Boolean = true
) {
    val isWeekly: Boolean
        get() = period == BonusConfig.PERIOD_WEEK
}

/** TOTP parameters of the guardian codes, see docs/device-api.md "Guardian codes". The secret must never be shown or logged. */
@Serializable
data class GuardianCodeConfig(
    val secret: String = "",
    val digits: Int = 8,
    val periodSeconds: Int = 60,
    val toleranceSteps: Int = 3
) {
    override fun toString(): String = "GuardianCodeConfig(digits=$digits, periodSeconds=$periodSeconds, toleranceSteps=$toleranceSteps)"
}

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
    /** When true, clients must not collect automatic location or Wi-Fi/VPN timeline events. */
    val privacyMode: Boolean = false,
    val autoLocation: Boolean = false,
    val dailyLimitMinutes: Map<String, Int?> = emptyMap(),
    val windows: Map<String, TimeWindow?> = emptyMap(),
    val holiday: HolidayConfig? = null,
    val apps: List<AppPolicy> = emptyList(),
    val system: SystemPolicy = SystemPolicy(),
    val nextDns: NextDnsConfig? = null,
    val schedules: List<Schedule> = emptyList(),
    /** Server-configured choices displayed by the extra-time request control. */
    val extraTimePresets: List<Int> = emptyList(),
    /** Self-service time bonuses, null when the guardians configured none. */
    val bonuses: BonusConfig? = null,
    val locationSchedules: List<LocationSchedule> = emptyList(),
    val appUsedAfterSeconds: Int = 300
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

@Serializable
data class LocationSchedule(
    val id: String,
    val name: String,
    val days: List<String>,
    val start: String,
    val end: String,
    val latitude: Double,
    val longitude: Double,
    val radiusMeters: Int
)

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
