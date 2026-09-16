package net.ramadasnet.chapperone.domain

import java.time.LocalDate
import net.ramadasnet.chapperone.data.model.DeviceState
import net.ramadasnet.chapperone.data.model.TimeWindow

/**
 * Combines the server allowance (total across all devices of the child) with the seconds counted locally since
 * the last sync, so the remaining time is accurate offline and between heartbeats.
 */
object AllowanceCalculator {

    /** Effective allowance for a given day. */
    data class Effective(
        val date: String,
        val limitSeconds: Int?,
        val extraSeconds: Int,
        val usedSeconds: Int,
        val remainingSeconds: Int?,
        val window: TimeWindow?,
        val holiday: Boolean
    )

    /**
     * Computes the effective allowance for `today`.
     *
     * - `localUsedSeconds`: seconds counted by this device for `localDate`.
     * - `localUsedAtSync`: value of the local counter when the server allowance was last received.
     *
     * When the cached allowance is for another day (offline across midnight) the weekly configuration is used instead
     * and only the local counter is known.
     */
    fun effective(state: DeviceState, today: LocalDate, localDate: String, localUsedSeconds: Int, localUsedAtSync: Int): Effective {
        val todayKey = TimeRules.formatDate(today)
        val localUsed = if (localDate == todayKey) localUsedSeconds else 0
        val localAnchor = if (localDate == todayKey) localUsedAtSync else 0

        return if (state.allowance.date == todayKey) {
            val sinceSync = maxOf(0, localUsed - localAnchor)
            val used = state.allowance.usedSeconds + sinceSync
            Effective(
                date = todayKey,
                limitSeconds = state.allowance.dailyLimitSeconds,
                extraSeconds = state.allowance.extraSeconds,
                usedSeconds = used,
                remainingSeconds = TimeRules.remainingSeconds(state.allowance.dailyLimitSeconds, state.allowance.extraSeconds, used),
                window = state.window,
                holiday = state.allowance.holiday
            )
        } else {
            val rules = TimeRules.rulesFor(state.config, today)
            Effective(
                date = todayKey,
                limitSeconds = rules.limitSeconds,
                extraSeconds = 0,
                usedSeconds = localUsed,
                remainingSeconds = TimeRules.remainingSeconds(rules.limitSeconds, 0, localUsed),
                window = rules.window,
                holiday = rules.holiday
            )
        }
    }
}
