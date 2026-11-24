package net.ramadasnet.saidatela.domain

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import net.ramadasnet.saidatela.data.model.DeviceConfig
import net.ramadasnet.saidatela.data.model.HolidayConfig
import net.ramadasnet.saidatela.data.model.Schedule
import net.ramadasnet.saidatela.data.model.TimeWindow
import org.junit.Test

/** Family timezone clock, windows, holiday resolution and schedule matching. */
class TimeRulesTest {

    private val berlin = ZoneId.of("Europe/Berlin")

    @Test
    fun `location windows use the starting weekday when they cross midnight`() {
        val start = ZonedDateTime.of(2026, 9, 16, 23, 50, 0, 0, berlin)
        assertFalse(TimeRules.isScheduleActive(listOf("wed"), "23:50", "00:10", start.minusMinutes(1)))
        assertTrue(TimeRules.isScheduleActive(listOf("wed"), "23:50", "00:10", start))
        assertTrue(TimeRules.isScheduleActive(listOf("wed"), "23:50", "00:10", start.plusMinutes(19)))
        assertFalse(TimeRules.isScheduleActive(listOf("wed"), "23:50", "00:10", start.plusMinutes(20)))
    }

    @Test
    fun `today is computed in the family timezone, not UTC`() {
        // 2026-09-16 23:30 UTC is already 2026-09-17 01:30 in Berlin (UTC+2).
        val instant = Instant.parse("2026-09-16T23:30:00Z")
        assertEquals(LocalDate.of(2026, 9, 17), TimeRules.now("Europe/Berlin", instant).toLocalDate())
        assertEquals(LocalDate.of(2026, 9, 16), TimeRules.now("UTC", instant).toLocalDate())
        // 2026-09-17 03:00 UTC is still 2026-09-16 in Los Angeles (UTC-7).
        assertEquals(LocalDate.of(2026, 9, 16), TimeRules.now("America/Los_Angeles", Instant.parse("2026-09-17T03:00:00Z")).toLocalDate())
    }

    @Test
    fun `unknown timezone falls back to UTC`() {
        assertEquals(ZoneId.of("UTC"), TimeRules.zone("Mars/Olympus"))
        assertEquals(ZoneId.of("UTC"), TimeRules.zone(null))
    }

    @Test
    fun `weekday keys match the API`() {
        assertEquals("mon", TimeRules.weekdayKey(LocalDate.of(2026, 9, 14).dayOfWeek))
        assertEquals("wed", TimeRules.weekdayKey(LocalDate.of(2026, 9, 16).dayOfWeek))
        assertEquals("sun", TimeRules.weekdayKey(LocalDate.of(2026, 9, 20).dayOfWeek))
    }

    @Test
    fun `clock parsing`() {
        assertEquals(LocalTime.of(8, 0), TimeRules.parseClock("08:00"))
        assertEquals(LocalTime.of(21, 45), TimeRules.parseClock("21:45"))
        assertEquals(LocalTime.MAX, TimeRules.parseClock("24:00"))
        assertNull(TimeRules.parseClock("24:15"))
        assertNull(TimeRules.parseClock("24:01"))
        assertNull(TimeRules.parseClock("8"))
        assertNull(TimeRules.parseClock("25:00"))
        assertNull(TimeRules.parseClock(null))
    }

    @Test
    fun `window is inclusive at the start and exclusive at the end`() {
        val window = TimeWindow("08:00", "21:00")
        assertTrue(TimeRules.isInsideWindow(window, LocalTime.of(8, 0)))
        assertTrue(TimeRules.isInsideWindow(window, LocalTime.of(20, 59)))
        assertFalse(TimeRules.isInsideWindow(window, LocalTime.of(21, 0)))
        assertFalse(TimeRules.isInsideWindow(window, LocalTime.of(7, 59)))
        assertTrue(TimeRules.isInsideWindow(null, LocalTime.of(3, 0)))
        assertFalse(TimeRules.isInsideWindow(TimeWindow("08:00", "08:00"), LocalTime.of(8, 0)))
        assertTrue(TimeRules.isInsideWindow(TimeWindow("08:00", "24:00"), LocalTime.of(23, 59)))
    }

    @Test
    fun `overnight window spans midnight`() {
        val window = TimeWindow("22:00", "06:00")
        assertTrue(TimeRules.isInsideWindow(window, LocalTime.of(23, 0)))
        assertTrue(TimeRules.isInsideWindow(window, LocalTime.of(2, 0)))
        assertFalse(TimeRules.isInsideWindow(window, LocalTime.of(12, 0)))
        assertFalse(TimeRules.isInsideWindow(window, LocalTime.of(6, 0)))
    }

    @Test
    fun `seconds until window end`() {
        val window = TimeWindow("08:00", "21:00")
        assertEquals(15 * 60L, TimeRules.secondsUntilWindowEnd(window, LocalTime.of(20, 45)))
        assertNull(TimeRules.secondsUntilWindowEnd(window, LocalTime.of(22, 0)))
        assertNull(TimeRules.secondsUntilWindowEnd(null, LocalTime.of(20, 45)))
        // Overnight: at 23:00 the 22:00-06:00 window ends in 7 hours.
        assertEquals(7 * 3600L, TimeRules.secondsUntilWindowEnd(TimeWindow("22:00", "06:00"), LocalTime.of(23, 0)))
        // Window until 24:00 at 23:00 ends in 1 hour.
        assertEquals(3600L, TimeRules.secondsUntilWindowEnd(TimeWindow("08:00", "24:00"), LocalTime.of(23, 0)))
    }

    @Test
    fun `weekly rules resolve limit and window per weekday`() {
        val config = DeviceConfig(
            dailyLimitMinutes = mapOf("mon" to 120, "sat" to null),
            windows = mapOf("mon" to TimeWindow("08:00", "21:00"), "sat" to null)
        )
        val monday = TimeRules.rulesFor(config, LocalDate.of(2026, 9, 14))
        assertEquals(7200, monday.limitSeconds)
        assertEquals(TimeWindow("08:00", "21:00"), monday.window)
        assertFalse(monday.holiday)

        val saturday = TimeRules.rulesFor(config, LocalDate.of(2026, 9, 19))
        assertNull(saturday.limitSeconds)
        assertNull(saturday.window)
    }

    @Test
    fun `holiday mode overrides the weekly rules inside its date range only`() {
        val config = DeviceConfig(
            dailyLimitMinutes = mapOf("wed" to 120),
            windows = mapOf("wed" to TimeWindow("08:00", "21:00")),
            holiday = HolidayConfig(enabled = true, startDate = "2026-12-20", endDate = "2027-01-06", dailyLimitMinutes = 300, window = TimeWindow("09:00", "22:30"))
        )
        val inHoliday = TimeRules.rulesFor(config, LocalDate.of(2026, 12, 23))
        assertTrue(inHoliday.holiday)
        assertEquals(300 * 60, inHoliday.limitSeconds)
        assertEquals(TimeWindow("09:00", "22:30"), inHoliday.window)

        val lastDay = TimeRules.rulesFor(config, LocalDate.of(2027, 1, 6))
        assertTrue(lastDay.holiday)

        val after = TimeRules.rulesFor(config, LocalDate.of(2027, 1, 7))
        assertFalse(after.holiday)

        val disabled = config.copy(holiday = config.holiday?.copy(enabled = false))
        assertFalse(TimeRules.rulesFor(disabled, LocalDate.of(2026, 12, 23)).holiday)
    }

    @Test
    fun `schedule matches weekday and time range`() {
        val homework = Schedule(id = "s1", days = listOf("mon", "tue", "wed", "thu", "fri"), start = "15:00", end = "17:00", action = Schedule.ALLOW_ONLY)
        assertTrue(TimeRules.isScheduleActive(homework, ZonedDateTime.of(2026, 9, 16, 15, 0, 0, 0, berlin)))
        assertTrue(TimeRules.isScheduleActive(homework, ZonedDateTime.of(2026, 9, 16, 16, 59, 0, 0, berlin)))
        assertFalse(TimeRules.isScheduleActive(homework, ZonedDateTime.of(2026, 9, 16, 17, 0, 0, 0, berlin)))
        assertFalse(TimeRules.isScheduleActive(homework, ZonedDateTime.of(2026, 9, 19, 16, 0, 0, 0, berlin))) // Saturday
    }

    @Test
    fun `overnight schedule is active after midnight when it started the previous day`() {
        val night = Schedule(id = "s2", days = listOf("sun"), start = "20:00", end = "02:00", action = Schedule.BLOCK_ALL)
        // Sunday 21:00 -> active. Monday 01:00 -> active (started Sunday). Monday 21:00 -> not active.
        assertTrue(TimeRules.isScheduleActive(night, ZonedDateTime.of(2026, 9, 20, 21, 0, 0, 0, berlin)))
        assertTrue(TimeRules.isScheduleActive(night, ZonedDateTime.of(2026, 9, 21, 1, 0, 0, 0, berlin)))
        assertFalse(TimeRules.isScheduleActive(night, ZonedDateTime.of(2026, 9, 21, 21, 0, 0, 0, berlin)))
    }

    @Test
    fun `remaining seconds includes extra time and never goes negative`() {
        assertEquals(4400, TimeRules.remainingSeconds(7200, 600, 3400))
        assertEquals(0, TimeRules.remainingSeconds(7200, 0, 9000))
        assertNull(TimeRules.remainingSeconds(null, 600, 3400))
    }
}
