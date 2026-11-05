namespace Saidatela.Core.Domain;

/// <summary>Clock-agnostic counted intervals, retaining fractional seconds across starts and stops.</summary>
public class UsageTracker(int initialSeconds = 0)
{
    private readonly object gate = new();
    private long accumulatedMillis = initialSeconds * 1000L;
    private long? countingSinceMillis;
    public bool IsCounting { get { lock (gate) return countingSinceMillis is not null; } }
    public void Start(long nowMillis) { lock (gate) countingSinceMillis ??= nowMillis; }
    public void Stop(long nowMillis)
    {
        lock (gate)
        {
            if (countingSinceMillis is not { } since) return;
            accumulatedMillis += Math.Max(0, nowMillis - since);
            countingSinceMillis = null;
        }
    }
    public int Snapshot(long nowMillis)
    {
        lock (gate) return (int)((accumulatedMillis + (countingSinceMillis is { } since ? Math.Max(0, nowMillis - since) : 0)) / 1000);
    }
    public void Reset(int seconds, long nowMillis)
    {
        lock (gate)
        {
            accumulatedMillis = seconds * 1000L;
            if (countingSinceMillis is not null) countingSinceMillis = nowMillis;
        }
    }
}
