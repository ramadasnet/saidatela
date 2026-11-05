using System.Globalization;
using Saidatela.Core.Data.Model;

namespace Saidatela.Core.Domain;

/// <summary>Pure family-timezone helpers, daily rules and overnight schedules.</summary>
public static class TimeRules
{
    public record DayRules(int? LimitSeconds, TimeWindow? Window, bool Holiday);
    public static TimeZoneInfo Zone(string? timezone)
    {
        try { return TimeZoneInfo.FindSystemTimeZoneById(timezone ?? "UTC"); }
        catch (TimeZoneNotFoundException) { return TimeZoneInfo.Utc; }
        catch (InvalidTimeZoneException) { return TimeZoneInfo.Utc; }
    }
    public static DateTimeOffset Now(string? timezone, DateTimeOffset? instant = null) =>
        TimeZoneInfo.ConvertTime(instant ?? DateTimeOffset.UtcNow, Zone(timezone));
    public static string FormatDate(DateOnly date) => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    public static DateOnly? ParseDate(string? value) =>
        DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date) ? date : null;
    public static DateTimeOffset? ParseInstant(string? value) =>
        DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var instant) ? instant : null;
    public static string WeekdayKey(DayOfWeek day) => day switch
    {
        DayOfWeek.Monday => "mon",
        DayOfWeek.Tuesday => "tue",
        DayOfWeek.Wednesday => "wed",
        DayOfWeek.Thursday => "thu",
        DayOfWeek.Friday => "fri",
        DayOfWeek.Saturday => "sat",
        _ => "sun"
    };
    public static TimeOnly? ParseClock(string? value)
    {
        var parts = value?.Split(':');
        if (parts?.Length != 2 || !int.TryParse(parts[0], out var hour) || !int.TryParse(parts[1], out var minute)) return null;
        if (hour == 24 && minute == 0) return TimeOnly.MaxValue;
        return hour is >= 0 and <= 23 && minute is >= 0 and <= 59 ? new TimeOnly(hour, minute) : null;
    }
    public static bool IsWithin(string start, string end, TimeOnly time)
    {
        var from = ParseClock(start);
        var to = ParseClock(end);
        if (from is null || to is null) return true;
        if (from == to) return false;
        var beforeEnd = to == TimeOnly.MaxValue ? time <= to : time < to;
        return from <= to ? time >= from && beforeEnd : time >= from || beforeEnd;
    }
    public static bool IsInsideWindow(TimeWindow? window, TimeOnly time) =>
        window is null || IsWithin(window.Start, window.End, time);
    public static long? SecondsUntilWindowEnd(TimeWindow? window, TimeOnly time)
    {
        if (window is null || !IsInsideWindow(window, time) || ParseClock(window.End) is not { } to) return null;
        var current = (long)time.ToTimeSpan().TotalSeconds;
        var end = to == TimeOnly.MaxValue ? 86400L : (long)to.ToTimeSpan().TotalSeconds;
        return end >= current ? end - current : 86400 - current + end;
    }
    public static bool IsHoliday(DeviceConfig config, DateOnly date) =>
        config.Holiday is { Enabled: true } holiday && ParseDate(holiday.StartDate) is { } start &&
        ParseDate(holiday.EndDate) is { } end && date >= start && date <= end;
    public static DayRules RulesFor(DeviceConfig config, DateOnly date)
    {
        if (IsHoliday(config, date))
            return new(config.Holiday!.DailyLimitMinutes * 60, config.Holiday.Window, true);
        var key = WeekdayKey(date.DayOfWeek);
        return new(config.DailyLimitMinutes.GetValueOrDefault(key) * 60, config.Windows.GetValueOrDefault(key), false);
    }
    public static bool IsScheduleActive(Schedule schedule, DateTimeOffset now)
    {
        if (ParseClock(schedule.Start) is not { } from || ParseClock(schedule.End) is not { } to) return false;
        var time = TimeOnly.FromDateTime(now.DateTime);
        var today = WeekdayKey(now.DayOfWeek);
        return from <= to
            ? schedule.Days.Contains(today) && time >= from && time < to
            : (schedule.Days.Contains(today) && time >= from) ||
              (schedule.Days.Contains(WeekdayKey(now.AddDays(-1).DayOfWeek)) && time < to);
    }
    public static List<Schedule> ActiveSchedules(DeviceConfig config, DateTimeOffset now) =>
        config.Schedules.Where(s => IsScheduleActive(s, now)).ToList();
    public static int? RemainingSeconds(int? limitSeconds, int extraSeconds, int usedSeconds) =>
        limitSeconds is { } limit ? Math.Max(0, limit + extraSeconds - usedSeconds) : null;
}
