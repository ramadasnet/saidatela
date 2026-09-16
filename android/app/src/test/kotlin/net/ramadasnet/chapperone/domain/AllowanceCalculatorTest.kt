package net.ramadasnet.chapperone.domain

import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import net.ramadasnet.chapperone.data.model.Allowance
import net.ramadasnet.chapperone.data.model.DeviceConfig
import net.ramadasnet.chapperone.data.model.DeviceState
import net.ramadasnet.chapperone.data.model.HolidayConfig
import net.ramadasnet.chapperone.data.model.TimeWindow
import org.junit.Test

/** Effective allowance: server totals plus local usage since the last sync, and offline day rollover. */
class AllowanceCalculatorTest {

    private val today = LocalDate.of(2026, 9, 16) // Wednesday

    private val state = DeviceState(
        timezone = "Europe/Berlin",
        allowance = Allowance(date = "2026-09-16", dailyLimitSeconds = 7200, extraSeconds = 600, usedSeconds = 3400, remainingSeconds = 4400),
        window = TimeWindow("08:00", "21:00"),
        config = DeviceConfig(
            dailyLimitMinutes = mapOf("wed" to 120, "thu" to 180),
            windows = mapOf("wed" to TimeWindow("08:00", "21:00"), "thu" to TimeWindow("08:00", "22:00"))
        )
    )

    @Test
    fun `server allowance is used for today and local usage since sync is added`() {
        // Local counter is at 1000 s, it was 700 s when the server allowance arrived: 300 s more since then.
        val effective = AllowanceCalculator.effective(state, today, "2026-09-16", localUsedSeconds = 1000, localUsedAtSync = 700)
        assertEquals(7200, effective.limitSeconds)
        assertEquals(600, effective.extraSeconds)
        assertEquals(3700, effective.usedSeconds)
        assertEquals(7200 + 600 - 3700, effective.remainingSeconds)
        assertEquals(TimeWindow("08:00", "21:00"), effective.window)
        assertFalse(effective.holiday)
    }

    @Test
    fun `local usage never reduces the server total`() {
        val effective = AllowanceCalculator.effective(state, today, "2026-09-16", localUsedSeconds = 500, localUsedAtSync = 700)
        assertEquals(3400, effective.usedSeconds)
    }

    @Test
    fun `remaining is clamped at zero`() {
        val effective = AllowanceCalculator.effective(state, today, "2026-09-16", localUsedSeconds = 10_000, localUsedAtSync = 0)
        assertEquals(0, effective.remainingSeconds)
    }

    @Test
    fun `stale allowance falls back to the weekly configuration for the new day`() {
        // Cached allowance is for Wednesday, but it is already Thursday in the family timezone (offline overnight).
        val thursday = LocalDate.of(2026, 9, 17)
        val effective = AllowanceCalculator.effective(state, thursday, "2026-09-17", localUsedSeconds = 900, localUsedAtSync = 0)
        assertEquals("2026-09-17", effective.date)
        assertEquals(180 * 60, effective.limitSeconds)
        assertEquals(0, effective.extraSeconds)
        assertEquals(900, effective.usedSeconds)
        assertEquals(180 * 60 - 900, effective.remainingSeconds)
        assertEquals(TimeWindow("08:00", "22:00"), effective.window)
    }

    @Test
    fun `local counter from another day is ignored`() {
        val thursday = LocalDate.of(2026, 9, 17)
        val effective = AllowanceCalculator.effective(state, thursday, "2026-09-16", localUsedSeconds = 5000, localUsedAtSync = 5000)
        assertEquals(0, effective.usedSeconds)
        assertEquals(180 * 60, effective.remainingSeconds)
    }

    @Test
    fun `unlimited days have no remaining value`() {
        val unlimited = state.copy(allowance = state.allowance.copy(dailyLimitSeconds = null, remainingSeconds = null))
        val effective = AllowanceCalculator.effective(unlimited, today, "2026-09-16", localUsedSeconds = 100, localUsedAtSync = 0)
        assertNull(effective.limitSeconds)
        assertNull(effective.remainingSeconds)
    }

    @Test
    fun `holiday configuration applies when falling back to the weekly rules`() {
        val holidayState = state.copy(
            config = state.config.copy(holiday = HolidayConfig(enabled = true, startDate = "2026-09-17", endDate = "2026-09-30", dailyLimitMinutes = 300, window = TimeWindow("09:00", "22:30")))
        )
        val effective = AllowanceCalculator.effective(holidayState, LocalDate.of(2026, 9, 17), "2026-09-17", localUsedSeconds = 0, localUsedAtSync = 0)
        assertTrue(effective.holiday)
        assertEquals(300 * 60, effective.limitSeconds)
        assertEquals(TimeWindow("09:00", "22:30"), effective.window)
    }
}
