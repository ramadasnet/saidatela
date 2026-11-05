using Saidatela.Core.Data.Model;
using Saidatela.Core.Data.Store;
using Saidatela.Core.Domain;
using Saidatela.Core.Ipc;
using Xunit;

namespace Saidatela.Core.Tests;

public sealed class ServiceLogicTest : IDisposable
{
    private readonly string directory = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString());
    private readonly StateStore states;
    private readonly UsageStore usage;
    private readonly EnforcementController controller;
    private long instant;
    private DateTimeOffset now = DateTimeOffset.Parse("2026-05-04T12:00:00Z");
    private readonly AgentIdentity child = new("child", 1, false);
    private static TickRequest Tick(string app = "chrome.exe", bool locked = false, int idle = 0) => new(new(app, app, 20, 1), idle, locked, "en");

    public ServiceLogicTest()
    {
        states = new(directory);
        usage = new(directory);
        states.Save(new() { Allowance = new("2026-05-04", 3600) });
        controller = new(states, usage, () => now, () => instant);
    }

    [Fact]
    public void CountsWallTimeOnceAcrossSessionsAndCapsGaps()
    {
        controller.Tick(child, Tick(), false, true);
        instant = 1000;
        controller.Tick(child, Tick(), false, true);
        controller.Tick(child with { SessionId = 2 }, Tick(), false, true);
        instant = 20_000;
        controller.Tick(child, Tick(), false, true);
        controller.Persist();
        Assert.Equal(6, usage.Read().UsedSeconds);
        Assert.Equal(6, usage.Read().AppSeconds["chrome.exe"]);
    }

    [Theory]
    [InlineData(true, 0, "chrome.exe")]
    [InlineData(false, 300, "chrome.exe")]
    [InlineData(false, 0, "explorer.exe")]
    public void LockedIdleAndExemptDoNotCount(bool locked, int idle, string app)
    {
        controller.Tick(child, Tick(), false, true);
        instant = 1000;
        controller.Tick(child, Tick(app, locked, idle), false, true);
        controller.Persist();
        Assert.Equal(0, usage.Read().UsedSeconds);
    }

    [Fact]
    public void LockedSecondSessionCannotConsumeTheActiveSessionsClock()
    {
        controller.Tick(child, Tick(), false, true);
        for (var i = 1; i <= 3; i++)
        {
            instant = i * 1000;
            controller.Tick(child with { SessionId = 2 }, Tick(locked: true), false, true);
            controller.Tick(child, Tick(), false, true);
        }
        Assert.Equal(3, controller.Allowance()!.UsedSeconds);
    }

    [Fact]
    public void AdminNeverBlocksCountsOrCloses()
    {
        states.Save(states.Current! with { Config = new() { Apps = [new("chrome.exe", "block")] } });
        controller.Tick(child with { IsAdmin = true }, Tick(), true, true);
        instant = 3000;
        var result = controller.Tick(child with { IsAdmin = true }, Tick(), true, true);
        Assert.Null(result.View.Block);
        Assert.Null(result.Close);
        Assert.True(result.View.IsAdminAccount);
        Assert.True(result.View.ProtectionIncomplete);
        Assert.Equal(0, result.View.Allowance!.UsedSeconds);
    }

    [Fact]
    public void AppBlockClosesButDeviceBlockOnExemptDoesNot()
    {
        states.Save(states.Current! with { Window = new("14:00", "15:00") });
        var blocked = controller.Tick(child, Tick(), false, true);
        Assert.True(blocked.View.Block!.Close);
        Assert.NotNull(blocked.Close);
        var exempt = controller.Tick(child, Tick("explorer.exe"), false, true);
        Assert.False(exempt.View.Block!.Close);
        Assert.Null(exempt.Close);
        states.UpdateProtection(new(false));
        Assert.False(controller.StillBlocked(blocked.Close!));
    }

    [Fact]
    public void OwnOverlayKeepsActiveBlockAndPolicyChangesLiftIt()
    {
        states.Save(states.Current! with { Config = new() { Apps = [new("chrome.exe", "block")] } });
        Assert.True(controller.Tick(child, Tick(), false, true).View.Block!.Close);
        var overlay = controller.Tick(child, Tick("saidatela.exe"), false, true);
        Assert.False(overlay.View.Block!.Close);
        Assert.Equal(BlockReason.AppBlocked, overlay.View.Block.Reason);
        Assert.Null(overlay.Close);
        states.Save(states.Current! with { Config = new() });
        Assert.Null(controller.Tick(child, Tick("saidatela.exe"), false, true).View.Block);
    }

    [Fact]
    public void AllowedAppLiftsActiveBlockButAnotherSessionNeverInheritsIt()
    {
        states.Save(states.Current! with { Config = new() { Apps = [new("chrome.exe", "block")] } });
        controller.Tick(child, Tick(), false, true);
        Assert.Null(controller.Tick(child with { SessionId = 2 }, Tick("saidatela.exe"), false, true).View.Block);
        Assert.Null(controller.Tick(child, Tick("notepad.exe"), false, true).View.Block);
        Assert.Null(controller.Tick(child, Tick("saidatela.exe"), false, true).View.Block);
    }

    [Fact]
    public void RestoresAnchorsRollsFamilyDayAndClearsAfterUnlink()
    {
        usage.SetUsedSeconds("2026-05-04", 20, new() { ["chrome.exe"] = 20 });
        usage.MarkSynced("2026-05-04", 10, 10);
        Assert.Equal(10, controller.Allowance()!.UsedSeconds);
        now = now.AddDays(1);
        Assert.Equal(0, controller.Allowance()!.UsedSeconds);
        controller.Clear();
        states.Clear();
        Assert.False(controller.Tick(child, Tick(), false, false).View.Paired);
        Assert.Equal(0, usage.Read().UsedSeconds);
    }

    [Fact]
    public void TokensAreRandomBoundToUserAndSessionExpireAndConsume()
    {
        var access = new ParentAccess(() => instant);
        var token = access.Issue(child, true);
        Assert.True(access.Require(child, token));
        Assert.Throws<UnauthorizedAccessException>(() => access.Require(child with { SessionId = 2 }, token));
        Assert.Throws<UnauthorizedAccessException>(() => access.Require(child with { UserSid = "other" }, token));
        Assert.True(access.Require(child, token, true));
        Assert.Throws<UnauthorizedAccessException>(() => access.Require(child, token));
        var next = access.Issue(child, false);
        Assert.NotEqual(token, next);
        instant = 15 * 60_000;
        Assert.Throws<UnauthorizedAccessException>(() => access.Require(child, next));
        Assert.Throws<UnauthorizedAccessException>(() => access.Require(child, null));
    }

    [Fact]
    public void SyncAnchorsTheSentUsageNotTicksDuringTheRequest()
    {
        controller.Tick(child, Tick(), false, true);
        instant = 1000;
        controller.Tick(child, Tick(), false, true);
        controller.Persist();
        var sent = usage.Read();
        instant = 3000;
        controller.Tick(child, Tick(), false, true);
        var response = states.Current! with { Allowance = new("2026-05-04", 3600, UsedSeconds: 1) };
        states.SaveServerState(response);
        controller.MarkSynced(response, sent.UsedSeconds, sent.Date);
        Assert.Equal(3, controller.Allowance()!.UsedSeconds);
    }

    [Fact]
    public void MissingForegroundAndAllowAlwaysDoNotCountWhilePausedAppsStillCount()
    {
        states.Save(states.Current! with { Config = new() { Apps = [new("chrome.exe", "allow_always")] } });
        controller.Tick(child, Tick(), false, true);
        instant = 1000;
        controller.Tick(child, new(null, 0, false, "en"), false, true);
        instant = 2000;
        controller.Tick(child, Tick(), false, true);
        Assert.Equal(0, controller.Allowance()!.UsedSeconds);
        states.UpdateProtection(new(false));
        instant = 3000;
        controller.Tick(child, Tick("game.exe"), false, true);
        Assert.Equal(1, controller.Allowance()!.UsedSeconds);
    }

    [Fact]
    public void ClearingAccessRevokesCapabilitiesAndMalformedPinsConsumeAttempts()
    {
        var access = new ParentAccess(() => instant);
        var token = access.Issue(child, false);
        access.Clear();
        Assert.Throws<UnauthorizedAccessException>(() => access.Require(child, token));
        for (var i = 0; i < 5; i++) Assert.Equal("wrong_pin", Assert.Throws<InvalidOperationException>(() => access.VerifyPin("", _ => true)).Message);
        Assert.Equal("pin_locked", Assert.Throws<InvalidOperationException>(() => access.VerifyPin("1234", _ => true)).Message);
    }

    [Fact]
    public void PinLockoutIsGlobalDoublesAndSuccessResets()
    {
        var access = new ParentAccess(() => instant);
        for (var i = 0; i < 5; i++) Assert.Throws<InvalidOperationException>(() => access.VerifyPin("0000", _ => false));
        Assert.Equal("pin_locked", Assert.Throws<InvalidOperationException>(() => access.VerifyPin("1234", _ => true)).Message);
        instant = 30_000;
        for (var i = 0; i < 5; i++) Assert.Throws<InvalidOperationException>(() => access.VerifyPin("0000", _ => false));
        instant = 60_000;
        Assert.Equal("pin_locked", Assert.Throws<InvalidOperationException>(() => access.VerifyPin("1234", _ => true)).Message);
        instant = 90_000;
        access.VerifyPin("1234", _ => true);
        for (var i = 0; i < 5; i++) Assert.Throws<InvalidOperationException>(() => access.VerifyPin("0000", _ => false));
        instant += 30_000;
        access.VerifyPin("1234", _ => true);
    }

    public void Dispose() { if (Directory.Exists(directory)) Directory.Delete(directory, true); }
}
