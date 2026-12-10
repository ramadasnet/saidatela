using Saidatela.Core.Data.Model;
using Saidatela.Core.Domain;

namespace Saidatela.Core.Tests;

/// <summary>Android policy precedence cases, with Windows system executable defaults.</summary>
public class PolicyEngineTest
{
    private readonly PolicyEngine engine = new();
    private static readonly DateTimeOffset Afternoon = DateTimeOffset.Parse("2026-09-16T15:30:00+02:00");
    private static readonly TimeWindow Window = new("08:00", "21:00");
    private static DeviceState State(bool active = true, List<Schedule>? schedules = null, SystemPolicy? system = null) => new()
    {
        Timezone = "Europe/Berlin",
        Protection = new(active),
        Allowance = new("2026-09-16", 7200, RemainingSeconds: 7200),
        Window = Window,
        Config = new()
        {
            Apps = [new("whatsapp.exe", AppPolicy.AllowAlways), new("tiktok.exe", AppPolicy.Block)],
            System = system ?? new(StoreBlocked: true),
            Schedules = schedules ?? []
        }
    };
    private static PolicyInput Input(DeviceState state, string pkg, int? remaining = 7200, DateTimeOffset? now = null) =>
        new(state, now ?? Afternoon, pkg, remaining, Window);
    private static Schedule Homework(string action = Schedule.BlockAll, List<string>? apps = null, string day = "wed") =>
        new() { Id = "s1", Name = "Homework", Days = [day], Start = "15:00", End = "17:00", Action = action, Apps = apps ?? [] };

    [Fact]
    public void PausedProtectionStillCountsExceptAlwaysAllowed()
    {
        Assert.Equal(new Decision.Allow(true), engine.Evaluate(Input(State(false), "tiktok.exe", 0)));
        Assert.Equal(new Decision.Allow(false), engine.Evaluate(Input(State(false), "whatsapp.exe")));
        Assert.Equal(new Decision.Allow(true), engine.Evaluate(Input(State() with { Restricted = false }, "tiktok.exe", 0)));
    }
    [Fact]
    public void OutsideWindowBlocksEvenAlwaysAllowed()
    {
        Assert.Equal(new Decision.Block(BlockReason.OutsideWindow), engine.Evaluate(Input(State(), "whatsapp.exe", now: Afternoon.AddHours(7))));
        Assert.Equal(new Decision.Allow(true), engine.Evaluate(Input(State(), "game.exe", now: Afternoon.AddHours(8)) with { Window = null }));
    }
    [Fact]
    public void BlockAllWinsEvenOverAlwaysAllowed()
    {
        Assert.Equal(new Decision.Block(BlockReason.Schedule), engine.Evaluate(Input(State(schedules: [Homework()]), "whatsapp.exe")));
        Assert.Equal(new Decision.Allow(true), engine.Evaluate(Input(State(schedules: [Homework(day: "sun")]), "game.exe")));
    }
    [Fact]
    public void ExplicitBlockWinsOverAllowOnly()
    {
        Assert.Equal(new Decision.Block(BlockReason.AppBlocked),
            engine.Evaluate(Input(State(schedules: [Homework(Schedule.AllowOnly, ["tiktok.exe"])]), "tiktok.exe")));
    }
    [Fact]
    public void AllowOnlyRequiresMembershipAndStillConsumesAllowance()
    {
        var state = State(schedules: [Homework(Schedule.AllowOnly, ["classroom.exe"])]);
        foreach (var pkg in new[] { "game.exe", "whatsapp.exe" })
            Assert.Equal(new Decision.Block(BlockReason.Schedule), engine.Evaluate(Input(state, pkg)));
        Assert.Equal(new Decision.Allow(true), engine.Evaluate(Input(state, "classroom.exe")));
        Assert.Equal(new Decision.Block(BlockReason.TimeUp), engine.Evaluate(Input(state, "classroom.exe", 0)));
        state = state with { Config = state.Config with { Schedules = [Homework(Schedule.AllowOnly, ["classroom.exe"]), Homework(Schedule.AllowOnly, ["notes.exe"])] } };
        Assert.Equal(new Decision.Allow(true), engine.Evaluate(Input(state, "notes.exe")));
    }
    [Fact]
    public void SettingsAndStoreBlocksUseWindowsDefaults()
    {
        foreach (var pkg in PolicyInput.DefaultSettingsPackages)
            Assert.Equal(new Decision.Block(BlockReason.SettingsBlocked), engine.Evaluate(Input(State(system: new(true, true)), pkg)));
        Assert.Equal(new Decision.Block(BlockReason.StoreBlocked), engine.Evaluate(Input(State(), "winstore.app.exe")));
        Assert.Equal(new Decision.Allow(true), engine.Evaluate(Input(State(system: new()), "systemsettings.exe")));
        Assert.Equal(new Decision.Allow(true), engine.Evaluate(Input(State(system: new()), "winstore.app.exe")));
    }
    [Fact]
    public void ExhaustedUnlimitedAndDefaultAllowance()
    {
        Assert.Equal(new Decision.Block(BlockReason.TimeUp), engine.Evaluate(Input(State(), "game.exe", 0)));
        Assert.Equal(new Decision.Allow(false), engine.Evaluate(Input(State(), "whatsapp.exe", 0)));
        Assert.Equal(new Decision.Allow(true), engine.Evaluate(Input(State(), "game.exe", null)));
        Assert.Equal(new Decision.Allow(true), engine.Evaluate(Input(State(), "game.exe")));
        Assert.Equal(new Decision.Allow(false), engine.Evaluate(Input(State(), "whatsapp.exe")));
    }
    [Fact]
    public void OwnLauncherAndSystemAppsNeverBlockOrCount()
    {
        foreach (var pkg in PolicyInput.DefaultExemptPackages.Append("saidatela.exe").Append("launcher.exe"))
            Assert.Equal(new Decision.Allow(false), engine.Evaluate(Input(State(), pkg, 0, Afternoon.AddHours(8)) with { LauncherPackages = new HashSet<string> { "launcher.exe" } }));
    }
    [Fact]
    public void WholeDeviceBlockReportsWindowAndSchedule()
    {
        Assert.Equal(BlockReason.OutsideWindow, engine.IsDeviceBlocked(State(), Afternoon.AddHours(8), Window));
        Assert.Equal(BlockReason.Schedule, engine.IsDeviceBlocked(State(schedules: [Homework()]), Afternoon, Window));
        Assert.Null(engine.IsDeviceBlocked(State(), Afternoon, Window));
        Assert.Null(engine.IsDeviceBlocked(State(false), Afternoon.AddHours(8), Window));
        Assert.Null(engine.IsDeviceBlocked(State() with { Restricted = false }, Afternoon.AddHours(8), Window));
    }
    [Fact]
    public void ManualBlockBlocksEverythingUntilItLiftsOffline()
    {
        // 15:30 Berlin is 13:30 UTC.
        var state = State() with { ForceBlocked = true, ForceBlockedUntil = "2026-09-16T14:00:00Z" };
        Assert.Equal(new Decision.Block(BlockReason.ManualBlock), engine.Evaluate(Input(state, "whatsapp.exe")));
        Assert.Equal(BlockReason.ManualBlock, engine.IsDeviceBlocked(state, Afternoon, Window));
        Assert.Equal(new Decision.Allow(false), engine.Evaluate(Input(state, "whatsapp.exe", now: Afternoon.AddMinutes(30))));
        Assert.Null(engine.IsDeviceBlocked(state, Afternoon.AddMinutes(30), Window));
        Assert.Equal(new Decision.Block(BlockReason.ManualBlock), engine.Evaluate(Input(state with { ForceBlockedUntil = null }, "game.exe", now: Afternoon.AddMinutes(30))));
        Assert.Equal(new Decision.Allow(true), engine.Evaluate(Input(State(false) with { ForceBlocked = true }, "game.exe")));
    }
    [Fact]
    public void AllowAllLiftsAppsSchedulesAndStoreNotSettingsWindowOrBudget()
    {
        var state = State(schedules: [Homework()], system: new(true, true)) with { AllowAllAppsUntil = "2026-09-16T21:00:00Z" };
        Assert.Equal(new Decision.Allow(true), engine.Evaluate(Input(state, "tiktok.exe")));
        Assert.Equal(new Decision.Allow(true), engine.Evaluate(Input(state, "winstore.app.exe")));
        Assert.Equal(new Decision.Block(BlockReason.SettingsBlocked), engine.Evaluate(Input(state, "systemsettings.exe")));
        Assert.Equal(new Decision.Block(BlockReason.TimeUp), engine.Evaluate(Input(state, "tiktok.exe", 0)));
        Assert.Null(engine.IsDeviceBlocked(state, Afternoon, Window));
        Assert.Equal(new Decision.Block(BlockReason.OutsideWindow), engine.Evaluate(Input(state, "tiktok.exe", now: Afternoon.AddHours(7))));
    }
    [Fact]
    public void AllowAllExpiresOfflineAndInvalidDeadlineIsInactive()
    {
        var state = State(schedules: [Homework()], system: new(true, true)) with { AllowAllAppsUntil = "2026-09-16T12:00:00Z" };
        Assert.Equal(new Decision.Block(BlockReason.Schedule), engine.Evaluate(Input(state, "tiktok.exe")));
        Assert.Equal(BlockReason.Schedule, engine.IsDeviceBlocked(state, Afternoon, Window));
        var noSchedule = state with { Config = state.Config with { Schedules = [] } };
        Assert.Equal(new Decision.Block(BlockReason.StoreBlocked), engine.Evaluate(Input(noSchedule, "winstore.app.exe")));
        Assert.Equal(new Decision.Block(BlockReason.SettingsBlocked), engine.Evaluate(Input(noSchedule, "systemsettings.exe")));
        Assert.Equal(new Decision.Block(BlockReason.AppBlocked), engine.Evaluate(Input(State() with { AllowAllAppsUntil = "not-a-date" }, "tiktok.exe")));
        Assert.Equal(new Decision.Block(BlockReason.AppBlocked), engine.Evaluate(Input(State() with { AllowAllAppsUntil = Afternoon.ToString("O") }, "tiktok.exe")));
    }
}
