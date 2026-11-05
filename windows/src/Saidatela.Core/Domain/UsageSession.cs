using System.Diagnostics;
using Saidatela.Core.Data.Store;

namespace Saidatela.Core.Domain;

/// <summary>Runtime usage owner with injectable wall/monotonic clocks and family-midnight rollover.</summary>
public sealed class UsageSession(UsageStore usageStore, StateStore stateStore,
    Func<DateTimeOffset>? clock = null, Func<long>? monotonicClock = null)
{
    private readonly object gate = new();
    private readonly UsageTracker tracker = new();
    private readonly Func<DateTimeOffset> wall = clock ?? (() => DateTimeOffset.UtcNow);
    private readonly Func<long> monotonic = monotonicClock ?? (() => (long)Stopwatch.GetElapsedTime(0).TotalMilliseconds);
    private bool restored;
    private int lastPersistedSeconds = -1;
    private long lastPersistAt;
    public string Date { get; private set; } = "";
    public int UsedAtSync { get; private set; }
    public string EffectiveDate => Date.Length == 0 ? TimeRules.FormatDate(Today()) : Date;
    public int UsedSeconds() { lock (gate) return tracker.Snapshot(monotonic()); }
    public DateOnly Today() => DateOnly.FromDateTime(TimeRules.Now(stateStore.Current?.Timezone, wall()).DateTime);
    public void Restore()
    {
        lock (gate)
        {
            if (restored) return;
            var stored = usageStore.Read();
            Date = TimeRules.FormatDate(Today());
            tracker.Reset(stored.Date == Date ? stored.UsedSeconds : 0, monotonic());
            UsedAtSync = stored.Date == Date ? stored.LocalUsedAtSync : 0;
            if (stored.Date != Date) usageStore.SetUsedSeconds(Date, 0);
            lastPersistedSeconds = tracker.Snapshot(monotonic());
            restored = true;
        }
    }
    public void SetCounting(bool counting)
    {
        lock (gate) { if (counting) tracker.Start(monotonic()); else tracker.Stop(monotonic()); }
    }
    public void Tick()
    {
        lock (gate)
        {
            if (!restored) return;
            var today = TimeRules.FormatDate(Today());
            if (today != Date)
            {
                Date = today;
                UsedAtSync = 0;
                tracker.Reset(0, monotonic());
                usageStore.SetUsedSeconds(Date, 0);
                lastPersistedSeconds = 0;
                lastPersistAt = monotonic();
            }
            if (tracker.Snapshot(monotonic()) != lastPersistedSeconds && monotonic() - lastPersistAt >= 10_000) Persist();
        }
    }
    public void Persist()
    {
        lock (gate)
        {
            Restore();
            var seconds = tracker.Snapshot(monotonic());
            usageStore.SetUsedSeconds(Date, seconds);
            lastPersistedSeconds = seconds;
            lastPersistAt = monotonic();
        }
    }
    public void MarkSynced(int serverUsedSeconds)
    {
        lock (gate)
        {
            Restore();
            UsedAtSync = tracker.Snapshot(monotonic());
            usageStore.MarkSynced(Date, UsedAtSync, serverUsedSeconds);
        }
    }
    public void ResetAfterUnlink()
    {
        lock (gate)
        {
            restored = false;
            Date = "";
            UsedAtSync = 0;
            tracker.Stop(monotonic());
            tracker.Reset(0, monotonic());
            lastPersistedSeconds = -1;
            usageStore.Clear();
        }
    }
}
