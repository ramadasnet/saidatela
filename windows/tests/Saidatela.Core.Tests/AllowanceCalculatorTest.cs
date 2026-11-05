using Saidatela.Core.Data.Model;
using Saidatela.Core.Domain;

namespace Saidatela.Core.Tests;

public class AllowanceCalculatorTest
{
    private readonly DateOnly today = new(2026, 9, 16);
    private readonly DeviceState state = new()
    {
        Timezone = "Europe/Berlin",
        Allowance = new("2026-09-16", 7200, 600, 3400, 4400),
        Window = new("08:00", "21:00"),
        Config = new() { DailyLimitMinutes = new() { ["wed"] = 120, ["thu"] = 180 }, Windows = new() { ["wed"] = new("08:00", "21:00"), ["thu"] = new("08:00", "22:00") } }
    };
    [Fact]
    public void ServerTotalPlusLocalSinceSync()
    {
        var result = AllowanceCalculator.Effective(state, today, "2026-09-16", 1000, 700);
        Assert.Equal(7200, result.LimitSeconds);
        Assert.Equal(600, result.ExtraSeconds);
        Assert.Equal(3700, result.UsedSeconds);
        Assert.Equal(4100, result.RemainingSeconds);
        Assert.Equal(new("08:00", "21:00"), result.Window);
        Assert.False(result.Holiday);
    }
    [Fact]
    public void LocalNeverReducesServerTotal() =>
        Assert.Equal(3400, AllowanceCalculator.Effective(state, today, "2026-09-16", 500, 700).UsedSeconds);
    [Fact]
    public void RemainingClamps() =>
        Assert.Equal(0, AllowanceCalculator.Effective(state, today, "2026-09-16", 10000, 0).RemainingSeconds);
    [Fact]
    public void StaleAllowanceUsesWeeklyRules()
    {
        var result = AllowanceCalculator.Effective(state, new(2026, 9, 17), "2026-09-17", 900, 0);
        Assert.Equal("2026-09-17", result.Date);
        Assert.Equal(10800, result.LimitSeconds);
        Assert.Equal(0, result.ExtraSeconds);
        Assert.Equal(900, result.UsedSeconds);
        Assert.Equal(9900, result.RemainingSeconds);
        Assert.Equal(new("08:00", "22:00"), result.Window);
    }
    [Fact]
    public void PreviousDayLocalCounterIgnored()
    {
        var result = AllowanceCalculator.Effective(state, new(2026, 9, 17), "2026-09-16", 5000, 5000);
        Assert.Equal(0, result.UsedSeconds);
        Assert.Equal(10800, result.RemainingSeconds);
    }
    [Fact]
    public void UnlimitedHasNoRemaining()
    {
        var unlimited = state with { Allowance = state.Allowance with { DailyLimitSeconds = null, RemainingSeconds = null } };
        var result = AllowanceCalculator.Effective(unlimited, today, "2026-09-16", 100, 0);
        Assert.Null(result.LimitSeconds);
        Assert.Null(result.RemainingSeconds);
    }
    [Fact]
    public void OfflineHolidayRules()
    {
        var holiday = state with { Config = state.Config with { Holiday = new(true, "2026-09-17", "2026-09-30", 300, new("09:00", "22:30")) } };
        var result = AllowanceCalculator.Effective(holiday, new(2026, 9, 17), "2026-09-17", 0, 0);
        Assert.True(result.Holiday);
        Assert.Equal(18000, result.LimitSeconds);
        Assert.Equal(new("09:00", "22:30"), result.Window);
    }
}
