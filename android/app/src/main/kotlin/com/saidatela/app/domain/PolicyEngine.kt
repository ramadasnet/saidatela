package net.ramadasnet.saidatela.domain

import java.time.Instant
import java.time.ZonedDateTime
import java.time.format.DateTimeParseException
import net.ramadasnet.saidatela.data.model.AppPolicy
import net.ramadasnet.saidatela.data.model.DeviceState
import net.ramadasnet.saidatela.data.model.Schedule
import net.ramadasnet.saidatela.data.model.TimeWindow

/** Why an app is blocked. */
enum class BlockReason {
    OUTSIDE_WINDOW,
    SCHEDULE,
    APP_BLOCKED,
    SETTINGS_BLOCKED,
    STORE_BLOCKED,
    TIME_UP,
    PROTECTED_SCREEN,
    PROTECTION_INCOMPLETE
}

/** Result of evaluating a foreground app against the policy. */
sealed class Decision {
    /** The app may stay in front; `countsUsage` tells whether the time spent in it consumes the allowance. */
    data class Allow(val countsUsage: Boolean) : Decision()

    /** The app must be closed and the blocked screen shown. */
    data class Block(val reason: BlockReason) : Decision()
}

/** Everything the engine needs to decide, gathered by the caller (no Android types). */
data class PolicyInput(
    val state: DeviceState,
    val now: ZonedDateTime,
    val packageName: String,
    val remainingSeconds: Int?,
    val window: TimeWindow?,
    val ownPackage: String,
    val launcherPackages: Set<String> = emptySet(),
    val settingsPackages: Set<String> = DEFAULT_SETTINGS_PACKAGES,
    val storePackages: Set<String> = DEFAULT_STORE_PACKAGES,
    val exemptPackages: Set<String> = DEFAULT_EXEMPT_PACKAGES,
    val locationFix: LocationFix? = null
) {
    companion object {
        /** OS Settings apps (stock and Samsung). */
        val DEFAULT_SETTINGS_PACKAGES: Set<String> = setOf("com.android.settings", "com.samsung.android.settings")

        /** App stores (Play Store and Galaxy Store). */
        val DEFAULT_STORE_PACKAGES: Set<String> = setOf("com.android.vending", "com.sec.android.app.samsungapps")

        /** System VPN consent dialog: it can only grant the VPN consent Saidatela needs for NextDNS. */
        const val VPN_DIALOGS_PACKAGE = "com.android.vpndialogs"

        /** System packages that are never blocked nor counted (system UI, permission dialogs, keyboards). */
        val DEFAULT_EXEMPT_PACKAGES: Set<String> = setOf(
            "com.android.systemui",
            "com.android.permissioncontroller",
            "com.google.android.permissioncontroller",
            "com.android.inputmethod.latin",
            "com.google.android.inputmethod.latin",
            "com.samsung.android.honeyboard",
            "android"
        )
    }
}

/**
 * Pure decision engine implementing the enforcement precedence of docs/device-api.md:
 * 1. protection disabled -> nothing, 2. outside window -> block all, 3. block_all schedule, 4. app policy block,
 * 5. allow_only schedule, 6. settings / store blocks, 7. allowance exhausted, 8. allowed.
 * While allowAllAppsUntil is still ahead, steps 3-5 and the store block are skipped. Settings, the window and the daily limit stay.
 */
class PolicyEngine {

    /** True only while the allow-all instant is still in the future. A missing or unparseable value is inactive. */
    private fun allowAllAppsActive(state: DeviceState, now: ZonedDateTime): Boolean {
        val until = state.allowAllAppsUntil ?: return false
        return try {
            Instant.parse(until).isAfter(now.toInstant())
        } catch (_: DateTimeParseException) {
            false
        }
    }

    /** Evaluates the foreground package. */
    fun evaluate(input: PolicyInput): Decision {
        val state = input.state
        val pkg = input.packageName
        val policy = state.config.apps.firstOrNull { it.appId == pkg }?.policy
        val allowAlways = policy == AppPolicy.ALLOW_ALWAYS

        // Saidatela itself, the launcher and system UI are never blocked and never consume allowance.
        if (pkg == input.ownPackage || input.launcherPackages.contains(pkg) || input.exemptPackages.contains(pkg)) {
            return Decision.Allow(countsUsage = false)
        }

        // 1. Protection paused or the plan does not cover this device: no enforcement.
        //    Screen time is still counted (except allow_always apps).
        if (!state.protection.active || !state.restricted) {
            return Decision.Allow(countsUsage = !allowAlways)
        }

        // 2. Outside the allowed time of day: everything is blocked, including allow_always apps.
        if (!TimeRules.isInsideWindow(input.window, input.now.toLocalTime())) {
            return Decision.Block(BlockReason.OUTSIDE_WINDOW)
        }

        val allowAllApps = allowAllAppsActive(state, input.now)
        val schedules = if (allowAllApps) emptyList() else TimeRules.activeSchedules(state.config, input.now)

        // 3. A block_all schedule is active.
        if (schedules.any { it.action == Schedule.BLOCK_ALL }) {
            return Decision.Block(BlockReason.SCHEDULE)
        }

        // 4. App explicitly blocked by the parents. An open allow-all window lifts this until the deadline.
        if (!allowAllApps && policy == AppPolicy.BLOCK) {
            return Decision.Block(BlockReason.APP_BLOCKED)
        }

        // 5. allow_only schedules: the app must be listed in at least one active allow_only schedule.
        val allowOnly = schedules.filter { it.action == Schedule.ALLOW_ONLY }
        if (allowOnly.isNotEmpty() && allowOnly.none { it.apps.contains(pkg) }) {
            return Decision.Block(BlockReason.SCHEDULE)
        }

        if (!allowAlways && !allowAllApps && state.config.locationSchedules.any { rule ->
                TimeRules.isScheduleActive(rule.days, rule.start, rule.end, input.now) &&
                    (state.config.privacyMode || input.locationFix?.isInside(rule, input.now.toInstant()) != true)
            }) {
            return Decision.Block(BlockReason.SCHEDULE)
        }

        // 6. System apps. Settings stays blocked during allow-all. The store does not.
        if (state.config.system.settingsBlocked && input.settingsPackages.contains(pkg)) {
            return Decision.Block(BlockReason.SETTINGS_BLOCKED)
        }
        if (!allowAllApps && state.config.system.storeBlocked && input.storePackages.contains(pkg)) {
            return Decision.Block(BlockReason.STORE_BLOCKED)
        }

        // 7. Allowance exhausted: only allow_always apps survive.
        if (!allowAlways && input.remainingSeconds != null && input.remainingSeconds <= 0) {
            return Decision.Block(BlockReason.TIME_UP)
        }

        // 8. Allowed. allow_always apps do not consume the allowance.
        return Decision.Allow(countsUsage = !allowAlways)
    }

    /** True when the whole device is currently blocked (outside window or block_all schedule), used by the UI. */
    fun isDeviceBlocked(state: DeviceState, now: ZonedDateTime, window: TimeWindow?): BlockReason? {
        if (!state.protection.active || !state.restricted) return null
        if (!TimeRules.isInsideWindow(window, now.toLocalTime())) return BlockReason.OUTSIDE_WINDOW
        if (!allowAllAppsActive(state, now) && TimeRules.activeSchedules(state.config, now).any { it.action == Schedule.BLOCK_ALL }) return BlockReason.SCHEDULE
        return null
    }
}
