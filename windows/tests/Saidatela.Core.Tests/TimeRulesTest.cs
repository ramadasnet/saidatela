using Saidatela.Core.Data.Model;
using Saidatela.Core.Domain;

namespace Saidatela.Core.Tests;

public class TimeRulesTest
{
    [Fact]
    public void FamilyDateNotUtcDate()
    {
        var instant = DateTimeOffset.Parse("2026-09-16T23:30:00Z");
        Assert.Equal(new DateOnly(2026, 9, 17), DateOnly.FromDateTime(TimeRules.Now("Europe/Berlin", instant).DateTime));
        Assert.Equal(new DateOnly(2026, 9, 16), DateOnly.FromDateTime(TimeRules.Now("UTC", instant).DateTime));
        Assert.Equal(new DateOnly(2026, 9, 16), DateOnly.FromDateTime(TimeRules.Now("America/Los_Angeles", DateTimeOffset.Parse("2026-09-17T03:00:00Z")).DateTime));
    }
    [Fact]
    public void UnknownZoneFallsBack()
    {
        Assert.Equal(TimeZoneInfo.Utc, TimeRules.Zone("Mars/Olympus"));
        Assert.Equal(TimeZoneInfo.Utc, TimeRules.Zone(null));
    }
    [Theory]
    [InlineData(14, "mon")]
    [InlineData(16, "wed")]
    [InlineData(20, "sun")]
    public void WeekdayKeys(int day, string key) => Assert.Equal(key, TimeRules.WeekdayKey(new DateOnly(2026, 9, day).DayOfWeek));
    [Fact]
    public void ClockParsing()
    {
        Assert.Equal(new TimeOnly(8, 0), TimeRules.ParseClock("08:00"));
        Assert.Equal(new TimeOnly(21, 45), TimeRules.ParseClock("21:45"));
        Assert.Equal(TimeOnly.MaxValue, TimeRules.ParseClock("24:00"));
        foreach (var value in new[] { "24:15", "24:01", "8", "25:00", null, "" }) Assert.Null(TimeRules.ParseClock(value));
        Assert.Null(TimeRules.ParseDate("bad"));
        Assert.Null(TimeRules.ParseInstant("bad"));
    }
    [Fact]
    public void WindowStartInclusiveEndExclusive()
    {
        var window = new TimeWindow("08:00", "21:00");
        Assert.True(TimeRules.IsInsideWindow(window, new(8, 0)));
        Assert.True(TimeRules.IsInsideWindow(window, new(20, 59)));
        Assert.False(TimeRules.IsInsideWindow(window, new(21, 0)));
        Assert.False(TimeRules.IsInsideWindow(window, new(7, 59)));
        Assert.True(TimeRules.IsInsideWindow(null, new(3, 0)));
        Assert.False(TimeRules.IsInsideWindow(new("08:00", "08:00"), new(8, 0)));
        Assert.True(TimeRules.IsInsideWindow(new("08:00", "24:00"), new(23, 59)));
        Assert.True(TimeRules.IsInsideWindow(new("bad", "21:00"), new(3, 0)));
    }
    [Fact]
    public void OvernightWindow()
    {
        var window = new TimeWindow("22:00", "06:00");
        Assert.True(TimeRules.IsInsideWindow(window, new(23, 0)));
        Assert.True(TimeRules.IsInsideWindow(window, new(2, 0)));
        Assert.False(TimeRules.IsInsideWindow(window, new(12, 0)));
        Assert.False(TimeRules.IsInsideWindow(window, new(6, 0)));
    }
    [Fact]
    public void SecondsUntilEnd()
    {
        var window = new TimeWindow("08:00", "21:00");
        Assert.Equal(900L, TimeRules.SecondsUntilWindowEnd(window, new(20, 45)));
        Assert.Null(TimeRules.SecondsUntilWindowEnd(window, new(22, 0)));
        Assert.Null(TimeRules.SecondsUntilWindowEnd(null, new(20, 45)));
        Assert.Equal(7 * 3600L, TimeRules.SecondsUntilWindowEnd(new("22:00", "06:00"), new(23, 0)));
        Assert.Equal(3600L, TimeRules.SecondsUntilWindowEnd(new("08:00", "24:00"), new(23, 0)));
    }
    [Fact]
    public void WeeklyRules()
    {
        var config = new DeviceConfig { DailyLimitMinutes = new() { ["mon"] = 120, ["sat"] = null }, Windows = new() { ["mon"] = new("08:00", "21:00"), ["sat"] = null } };
        var monday = TimeRules.RulesFor(config, new(2026, 9, 14));
        Assert.Equal(7200, monday.LimitSeconds);
        Assert.Equal(new("08:00", "21:00"), monday.Window);
        Assert.False(monday.Holiday);
        var saturday = TimeRules.RulesFor(config, new(2026, 9, 19));
        Assert.Null(saturday.LimitSeconds);
        Assert.Null(saturday.Window);
    }
    [Fact]
    public void HolidayOverridesOnlyInsideEnabledRange()
    {
        var config = new DeviceConfig
        {
            DailyLimitMinutes = new() { ["wed"] = 120 },
            Windows = new() { ["wed"] = new("08:00", "21:00") },
            Holiday = new(true, "2026-12-20", "2027-01-06", 300, new("09:00", "22:30"))
        };
        var rules = TimeRules.RulesFor(config, new(2026, 12, 23));
        Assert.True(rules.Holiday);
        Assert.Equal(18000, rules.LimitSeconds);
        Assert.Equal(new("09:00", "22:30"), rules.Window);
        Assert.True(TimeRules.RulesFor(config, new(2026, 12, 20)).Holiday);
        Assert.True(TimeRules.RulesFor(config, new(2027, 1, 6)).Holiday);
        Assert.False(TimeRules.RulesFor(config, new(2027, 1, 7)).Holiday);
        Assert.False(TimeRules.RulesFor(config with { Holiday = config.Holiday with { Enabled = false } }, new(2026, 12, 23)).Holiday);
        Assert.False(TimeRules.IsHoliday(config with { Holiday = config.Holiday with { StartDate = "bad" } }, new(2026, 12, 23)));
    }
    [Fact]
    public void ScheduleWeekdayAndClock()
    {
        var schedule = new Schedule { Id = "s1", Days = ["mon", "tue", "wed", "thu", "fri"], Start = "15:00", End = "17:00", Action = Schedule.AllowOnly };
        Assert.True(TimeRules.IsScheduleActive(schedule, DateTimeOffset.Parse("2026-09-16T15:00:00+02:00")));
        Assert.True(TimeRules.IsScheduleActive(schedule, DateTimeOffset.Parse("2026-09-16T16:59:00+02:00")));
        Assert.False(TimeRules.IsScheduleActive(schedule, DateTimeOffset.Parse("2026-09-16T17:00:00+02:00")));
        Assert.False(TimeRules.IsScheduleActive(schedule, DateTimeOffset.Parse("2026-09-19T16:00:00+02:00")));
        Assert.False(TimeRules.IsScheduleActive(schedule with { Start = "bad" }, DateTimeOffset.UtcNow));
        Assert.Empty(TimeRules.ActiveSchedules(new(), DateTimeOffset.UtcNow));
    }
    [Fact]
    public void OvernightScheduleUsesPreviousWeekday()
    {
        var night = new Schedule { Id = "s2", Days = ["sun"], Start = "20:00", End = "02:00", Action = Schedule.BlockAll };
        Assert.True(TimeRules.IsScheduleActive(night, DateTimeOffset.Parse("2026-09-20T21:00:00+02:00")));
        Assert.True(TimeRules.IsScheduleActive(night, DateTimeOffset.Parse("2026-09-21T01:00:00+02:00")));
        Assert.False(TimeRules.IsScheduleActive(night, DateTimeOffset.Parse("2026-09-21T21:00:00+02:00")));
    }
    [Fact]
    public void RemainingIncludesExtraAndClamps()
    {
        Assert.Equal(4400, TimeRules.RemainingSeconds(7200, 600, 3400));
        Assert.Equal(0, TimeRules.RemainingSeconds(7200, 0, 9000));
        Assert.Null(TimeRules.RemainingSeconds(null, 600, 3400));
    }
}
