using Saidatela.Core.Data.Model;
using Saidatela.Core.Data.Store;
using Saidatela.Core.Domain;

namespace Saidatela.Core.Tests;

/// <summary>Real files exercise restart persistence, atomic local pause merging and bounded queues.</summary>
public class StoreTest : IDisposable
{
    private readonly string directory = Path.Combine(Path.GetTempPath(), "saidatela-tests-" + Guid.NewGuid());
    private StateStore State => new(directory);
    private QueueStore Queue => new(directory);
    private static readonly ProtectionState Pause = new(false, "2026-10-04T10:00:00Z", "code", "2026-10-04T10:10:00Z");
    private static readonly ProtectionRequest Report = new(false, "code", 10);
    public void Dispose() { if (Directory.Exists(directory)) Directory.Delete(directory, true); }

    [Fact]
    public void LocalPauseSurvivesOlderServerStateAndRestart()
    {
        State.Save(new());
        State.ApplyLocalProtection(Pause, Report, 42);
        State.SaveServerState(new());
        State.ApplyLocalProtection(new(), new(true, "manual"));
        Assert.Equal(42, State.GuardianCodeCounter());
        State.ApplyLocalProtection(Pause, Report);
        Assert.Equal(Pause, State.Read()!.Protection);
        Assert.Equal(Report, State.PendingProtection());
        Assert.Equal(42, State.GuardianCodeCounter());
    }
    [Fact]
    public void ServerWinsAfterReportDelivered()
    {
        State.Save(new());
        State.ApplyLocalProtection(Pause, Report);
        State.ClearPendingProtection();
        State.SaveServerState(new());
        Assert.True(State.Read()!.Protection.Active);
        Assert.Null(State.PendingProtection());
    }
    [Fact]
    public void NoPendingServerWinsImmediately()
    {
        State.Save(new() { Protection = Pause });
        State.SaveServerState(new());
        Assert.True(State.Read()!.Protection.Active);
    }
    [Fact]
    public void ClearingOlderIdenticalPauseKeepsNewGeneration()
    {
        State.Save(new());
        var first = State.ApplyLocalProtection(Pause, Report);
        var second = State.ApplyLocalProtection(Pause, Report);
        Assert.NotEqual(first, second);
        State.ClearPendingProtectionIf(first);
        Assert.Equal(Report, State.PendingProtection());
        Assert.Equal(second, State.PeekPendingProtection()!.Generation);
        State.ClearPendingProtectionIf(second);
        Assert.Null(State.PendingProtection());
    }
    [Fact]
    public void RetryDeadlinesPersistAndClear()
    {
        const long deadline = 1_700_000_000_000;
        State.SetProtectionRetryAt(deadline);
        Assert.Equal(deadline, State.ProtectionRetryAt());
        Queue.SetAckRetryAt(deadline);
        Assert.Equal(deadline, Queue.AckRetryAt());
        Queue.SetAckRetryAt(0);
        State.SetProtectionRetryAt(0);
        Assert.Equal(0, Queue.AckRetryAt());
        Assert.Equal(0, State.ProtectionRetryAt());
    }
    [Fact]
    public void ExponentialBackoffPersistsCapsAndResets()
    {
        Queue.ScheduleEventRetry(100);
        Assert.Equal(30100, Queue.EventRetryAt());
        Queue.ScheduleEventRetry(200);
        Assert.Equal(60200, Queue.EventRetryAt());
        for (var i = 0; i < 20; i++) Queue.ScheduleEventRetry(0);
        Assert.Equal(1800000, Queue.EventRetryAt());
        Queue.ResetEventRetry();
        Assert.Equal(0, Queue.EventRetryAt());
        Queue.ScheduleEventRetry(0, 90000);
        Assert.Equal(90000, Queue.EventRetryAt());
        State.ScheduleProtectionRetry(100);
        Assert.Equal(30100, State.ProtectionRetryAt());
        State.ScheduleProtectionRetry(0);
        Assert.Equal(60000, State.ProtectionRetryAt());
        State.ResetProtectionRetry();
        Assert.Equal(0, State.ProtectionRetryAt());
    }
    [Fact]
    public void EventQueueBoundedAndAcceptedBatchRemovalKeepsNewEvents()
    {
        var queue = Queue;
        for (var i = 0; i < 502; i++) queue.EnqueueEvent(new("wifi_connected", i.ToString()) { Data = new() { ["ssid"] = "Home" } });
        var sent = queue.PendingEvents();
        Assert.Equal(500, sent.Count);
        Assert.Equal("2", sent[0].At);
        queue.EnqueueEvent(new("vpn_connected", "new"));
        queue.RemoveEvents(sent);
        Assert.Equal("new", Assert.Single(Queue.PendingEvents()).At);
        queue.Clear();
        Assert.Empty(Queue.PendingEvents());
    }
    [Fact]
    public void AckReplacesSameIdAndHandledIdsAreBounded()
    {
        Queue.EnqueueAck(new("c1", "failed"));
        Queue.EnqueueAck(new("c1", "ok"));
        Assert.Equal("ok", Assert.Single(Queue.PendingAcks()).Result);
        Queue.RemoveAck("c1");
        Assert.Empty(Queue.PendingAcks());
        Assert.True(Queue.MarkCommandHandled("c1"));
        Assert.False(Queue.MarkCommandHandled("c1"));
        for (var i = 0; i < 101; i++) Queue.MarkCommandHandled("x" + i);
        Assert.False(Queue.IsCommandHandled("c1"));
        Assert.True(Queue.IsCommandHandled("x100"));
        for (var i = 0; i < 101; i++) Queue.EnqueueAck(new("a" + i, "ok"));
        Assert.Equal(100, Queue.PendingAcks().Count);
    }
    [Fact]
    public void UsageFamilyDateResetsAnchorsAndApps()
    {
        var usage = new UsageStore(directory);
        usage.SetUsedSeconds("2026-09-16", 1200, new() { ["chrome.exe"] = 600 });
        usage.MarkSynced("2026-09-16", 1000, 3000);
        var restored = new UsageStore(directory).Read();
        Assert.Equal(600, restored.AppSeconds["chrome.exe"]);
        Assert.Equal(1000, restored.LocalUsedAtSync);
        Assert.True(usage.MarkNotified("2026-09-16", "allowance5"));
        Assert.False(usage.MarkNotified("2026-09-16", "allowance5"));
        usage.MarkSynced("wrong-date", 0, 0);
        Assert.Equal(1000, usage.Read().LocalUsedAtSync);
        usage.SetUsedSeconds("2026-09-17", 0);
        Assert.Equal(0, usage.Read().LocalUsedAtSync);
        Assert.Equal(0, usage.Read().ServerUsedAtSync);
        Assert.Empty(usage.Read().AppSeconds);
        Assert.Empty(usage.Read().Notified);
        usage.Clear();
        Assert.Equal("", usage.Read().Date);
    }
    [Fact]
    public void EmptyCorruptAndUnlinkStores()
    {
        Assert.Null(State.Read());
        State.SetOnboardingStep(StateStore.StepDone);
        Assert.Equal(StateStore.StepDone, State.ReadOnboardingStep());
        State.ApplyLocalProtection(Pause, Report, 7);
        Queue.SetLastSsid("Home");
        Queue.SetAppsSignature("apps");
        Queue.SetLastLocationAt(42);
        Queue.SetLastAutoLocation(new(100, 1, 2, 3));
        Assert.Equal("Home", Queue.LastSsid());
        Assert.Equal("apps", Queue.AppsSignature());
        Assert.True(Queue.AppsSyncedAt() > 0);
        Assert.Equal(42, Queue.LastLocationAt());
        Assert.Equal(new AutoLocationFix(100, 1, 2, 3), new QueueStore(directory).LastAutoLocation());
        File.WriteAllText(Path.Combine(directory, "state.json"), "{broken");
        Assert.Null(State.Read());
        State.Clear();
        Queue.Clear();
        Assert.Equal(StateStore.StepPermissions, State.ReadOnboardingStep());
        Assert.Null(State.GuardianCodeCounter());
        Assert.Null(Queue.LastSsid());
        Assert.Empty(Directory.GetFiles(directory, "*.tmp"));
    }
    [Fact]
    public void ConcurrentInstancesDoNotLoseEdits()
    {
        Parallel.For(0, 20, i => Queue.EnqueueAck(new(i.ToString(), "ok")));
        Assert.Equal(20, Queue.PendingAcks().Count);
    }
}
