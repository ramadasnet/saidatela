using Saidatela.Core.Data.Model;
using Saidatela.Core.Data.Store;
using Saidatela.Core.Domain;

namespace Saidatela.Core.Tests;

public class UsageSessionTest : IDisposable
{
    private readonly string directory = Path.Combine(Path.GetTempPath(), "saidatela-session-" + Guid.NewGuid());
    private DateTimeOffset now = DateTimeOffset.Parse("2026-06-15T12:00:00Z");
    private long monotonic;
    private UsageStore Store => new(directory);
    private string Today => TimeRules.FormatDate(DateOnly.FromDateTime(now.UtcDateTime));
    private UsageSession Session() => new(Store, new(directory), () => now, () => monotonic);
    public void Dispose() { if (Directory.Exists(directory)) Directory.Delete(directory, true); }
    [Fact]
    public void PersistBeforeRestoreKeepsStoredDay()
    {
        Store.SetUsedSeconds(Today, 3400);
        Session().Persist();
        Assert.Equal(Today, Store.Read().Date);
        Assert.Equal(3400, Store.Read().UsedSeconds);
    }
    [Fact]
    public void RestoreSameDayCounterAndAnchors()
    {
        Store.SetUsedSeconds(Today, 1200);
        Store.MarkSynced(Today, 1200, 3000);
        var usage = Session();
        usage.Restore();
        Assert.Equal(Today, usage.Date);
        Assert.Equal(1200, usage.UsedSeconds());
        Assert.Equal(1200, usage.UsedAtSync);
        usage.Restore();
        Assert.Equal(1200, usage.UsedSeconds());
    }
    [Fact]
    public void RestoreDiscardsPreviousDay()
    {
        Store.SetUsedSeconds("2020-01-01", 3400);
        var usage = Session();
        usage.Restore();
        Assert.Equal(Today, usage.Date);
        Assert.Equal(0, usage.UsedSeconds());
        Assert.Equal(0, Store.Read().UsedSeconds);
        Assert.Equal(0, Store.Read().LocalUsedAtSync);
    }
    [Fact]
    public void MarkSyncedRecordsAnchors()
    {
        var usage = Session();
        usage.Restore();
        usage.MarkSynced(500);
        Assert.Equal(usage.Date, Store.Read().Date);
        Assert.Equal(usage.UsedAtSync, Store.Read().LocalUsedAtSync);
        Assert.Equal(500, Store.Read().ServerUsedAtSync);
    }
    [Fact]
    public void MidnightResetsCounterAndAnchors()
    {
        new StateStore(directory).Save(new DeviceState { Timezone = "UTC" });
        now = DateTimeOffset.Parse("2026-10-04T21:00:00Z");
        Store.SetUsedSeconds(Today, 1200);
        Store.MarkSynced(Today, 1200, 3000);
        var usage = Session();
        usage.Restore();
        Assert.Equal(1200, usage.UsedAtSync);
        now = DateTimeOffset.Parse("2026-10-05T02:00:00Z");
        usage.Tick();
        Assert.Equal("2026-10-05", usage.Date);
        Assert.Equal(0, usage.UsedSeconds());
        Assert.Equal(0, usage.UsedAtSync);
        Assert.Equal(usage.Date, Store.Read().Date);
        Assert.Equal(0, Store.Read().UsedSeconds);
        Assert.Equal(0, Store.Read().LocalUsedAtSync);
        Assert.Equal(0, Store.Read().ServerUsedAtSync);
    }
    [Fact]
    public void UnlinkDropsInMemoryCounterBeforePersist()
    {
        Store.SetUsedSeconds(Today, 3400);
        var usage = Session();
        usage.Restore();
        Assert.Equal(3400, usage.UsedSeconds());
        usage.ResetAfterUnlink();
        usage.Persist();
        Assert.Equal(0, usage.UsedSeconds());
        Assert.Equal(0, Store.Read().UsedSeconds);
    }
    [Fact]
    public void TickCountsAndPersistsPeriodically()
    {
        var usage = Session();
        usage.Restore();
        usage.SetCounting(true);
        monotonic = 12000;
        usage.Tick();
        Assert.Equal(12, Store.Read().UsedSeconds);
        usage.SetCounting(false);
        monotonic = 20000;
        Assert.Equal(12, usage.UsedSeconds());
    }
}
