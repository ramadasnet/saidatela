package net.ramadasnet.saidatela.domain

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import net.ramadasnet.saidatela.data.model.DeviceConfig
import net.ramadasnet.saidatela.data.model.Schedule
import net.ramadasnet.saidatela.data.model.TimeWindow

/**
 * Pure helpers for the family timezone clock: weekday keys, HH:MM windows, holiday resolution and schedules.
 * No Android dependencies so everything here is unit testable.
 */
object TimeRules {

    /** Effective rules for one day: daily limit (null = unlimited) and allowed window (null = unrestricted). */
    data class DayRules(
        val limitSeconds: Int?,
        val window: TimeWindow?,
        val holiday: Boolean
    )

    private val dateFormatter: DateTimeFormatter = DateTimeFormatter.ISO_LOCAL_DATE

    /** Resolves the family timezone, falling back to UTC for unknown names. */
    fun zone(timezone: String?): ZoneId = try {
        ZoneId.of(timezone ?: "UTC")
    } catch (ignored: Exception) {
        ZoneId.of("UTC")
    }

    /** Current date and time in the family timezone. */
    fun now(timezone: String?, instant: Instant = Instant.now()): ZonedDateTime = instant.atZone(zone(timezone))

    /** Formats a date as YYYY-MM-DD. */
    fun formatDate(date: LocalDate): String = date.format(dateFormatter)

    /** Parses a YYYY-MM-DD date, null when invalid. */
    fun parseDate(value: String?): LocalDate? = try {
        value?.let { LocalDate.parse(it, dateFormatter) }
    } catch (ignored: Exception) {
        null
    }

    /** Parses an ISO 8601 UTC timestamp, null when invalid. */
    fun parseInstant(value: String?): Instant? = try {
        value?.let { Instant.parse(it) }
    } catch (ignored: Exception) {
        null
    }

    /** Weekday key used by the API (`mon`..`sun`). */
    fun weekdayKey(day: DayOfWeek): String = when (day) {
        DayOfWeek.MONDAY -> "mon"
        DayOfWeek.TUESDAY -> "tue"
        DayOfWeek.WEDNESDAY -> "wed"
        DayOfWeek.THURSDAY -> "thu"
        DayOfWeek.FRIDAY -> "fri"
        DayOfWeek.SATURDAY -> "sat"
        DayOfWeek.SUNDAY -> "sun"
    }

    /** Parses HH:MM, null when invalid. */
    fun parseClock(value: String?): LocalTime? {
        if (value.isNullOrBlank()) return null
        val parts = value.split(":")
        if (parts.size != 2) return null
        val hour = parts[0].toIntOrNull() ?: return null
        val minute = parts[1].toIntOrNull() ?: return null
        // "24:00" is accepted as the end of the day.
        if (hour == 24 && minute == 0) return LocalTime.MAX
        if (hour !in 0..23 || minute !in 0..59) return null
        return LocalTime.of(hour, minute)
    }

    /**
     * True when `time` falls inside `start`-`end`. Ranges are inclusive at the start and exclusive at the end.
     * A range whose end is before its start spans midnight (22:00-06:00).
     */
    fun isWithin(start: String, end: String, time: LocalTime): Boolean {
        val from = parseClock(start) ?: return true
        val to = parseClock(end) ?: return true
        if (from == to) return false
        return if (from <= to) {
            !time.isBefore(from) && (if (to == LocalTime.MAX) !time.isAfter(to) else time.isBefore(to))
        } else {
            !time.isBefore(from) || (if (to == LocalTime.MAX) !time.isAfter(to) else time.isBefore(to))
        }
    }

    /** True when the time is inside the window; a null window means unrestricted. */
    fun isInsideWindow(window: TimeWindow?, time: LocalTime): Boolean = window == null || isWithin(window.start, window.end, time)

    /** Seconds until the window closes, null when there is no window or when the time is already outside of it. */
    fun secondsUntilWindowEnd(window: TimeWindow?, time: LocalTime): Long? {
        if (window == null || !isWithin(window.start, window.end, time)) return null
        val to = parseClock(window.end) ?: return null
        val current = time.toSecondOfDay().toLong()
        val end = if (to == LocalTime.MAX) 86_400L else to.toSecondOfDay().toLong()
        return if (end >= current) end - current else (86_400L - current) + end
    }

    /** True when the date is inside the holiday range (inclusive) of an enabled holiday configuration. */
    fun isHoliday(config: DeviceConfig, date: LocalDate): Boolean {
        val holiday = config.holiday ?: return false
        if (!holiday.enabled) return false
        val start = parseDate(holiday.startDate) ?: return false
        val end = parseDate(holiday.endDate) ?: return false
        return !date.isBefore(start) && !date.isAfter(end)
    }

    /** Resolves limit and window for the given date from the weekly configuration, holiday aware. */
    fun rulesFor(config: DeviceConfig, date: LocalDate): DayRules {
        if (isHoliday(config, date)) {
            val holiday = config.holiday!!
            return DayRules(limitSeconds = holiday.dailyLimitMinutes?.let { it * 60 }, window = holiday.window, holiday = true)
        }
        val key = weekdayKey(date.dayOfWeek)
        val limit = config.dailyLimitMinutes[key]?.let { it * 60 }
        return DayRules(limitSeconds = limit, window = config.windows[key], holiday = false)
    }

    /** True when the schedule is active at the given moment (weekday and time, including ranges spanning midnight). */
    fun isScheduleActive(schedule: Schedule, now: ZonedDateTime): Boolean = isScheduleActive(schedule.days, schedule.start, schedule.end, now)

    fun isScheduleActive(days: List<String>, start: String, end: String, now: ZonedDateTime): Boolean {
        val from = parseClock(start) ?: return false
        val to = parseClock(end) ?: return false
        val time = now.toLocalTime()
        val today = weekdayKey(now.dayOfWeek)
        return if (from <= to) {
            days.contains(today) && !time.isBefore(from) && time.isBefore(to)
        } else {
            val yesterday = weekdayKey(now.dayOfWeek.minus(1))
            (days.contains(today) && !time.isBefore(from)) || (days.contains(yesterday) && time.isBefore(to))
        }
    }

    /** All schedules active right now. */
    fun activeSchedules(config: DeviceConfig, now: ZonedDateTime): List<Schedule> = config.schedules.filter { isScheduleActive(it, now) }

    /** Remaining seconds given the limit (null = unlimited), extra time and used seconds. */
    fun remainingSeconds(limitSeconds: Int?, extraSeconds: Int, usedSeconds: Int): Int? = limitSeconds?.let { maxOf(0, it + extraSeconds - usedSeconds) }
}
