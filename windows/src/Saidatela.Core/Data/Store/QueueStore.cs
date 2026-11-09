using Saidatela.Core.Data.Model;
using Saidatela.Core.Domain;

namespace Saidatela.Core.Data.Store;

public record QueueData
{
    public List<DeviceEvent> Events { get; init; } = [];
    public List<PendingCommandAck> Acks { get; init; } = [];
    public List<string> HandledCommands { get; init; } = [];
    public string? LastSsid { get; init; }
    public string? AppsSignature { get; init; }
    public long AppsSyncedAt { get; init; }
    public long LastLocationAt { get; init; }
    public AutoLocationFix? LastAutoLocation { get; init; }
    public long AckRetryAt { get; init; }
    public long EventRetryAt { get; init; }
    public long EventBackoffMillis { get; init; } = 30_000;
}

/// <summary>Bounded offline events, acknowledgements and sync bookkeeping, surviving restarts.</summary>
public sealed class QueueStore(string directory)
{
    private readonly JsonFile<QueueData> file = new(directory, "queues.json");
    public void EnqueueEvent(DeviceEvent entry) => file.Update(s => s with { Events = s.Events.Append(entry).TakeLast(500).ToList() });
    public List<DeviceEvent> PendingEvents() => file.Read().Events;
    private static bool SameEvent(DeviceEvent a, DeviceEvent b) =>
        a.Type == b.Type && a.At == b.At && a.Data.Count == b.Data.Count &&
        a.Data.All(p => b.Data.TryGetValue(p.Key, out var value) && value == p.Value);
    public void RemoveEvents(List<DeviceEvent> sent) =>
        file.Update(s => s with { Events = s.Events.Where(e => !sent.Any(x => SameEvent(e, x))).ToList() });
    public void EnqueueAck(PendingCommandAck ack) =>
        file.Update(s => s with { Acks = s.Acks.Where(a => a.CommandId != ack.CommandId).Append(ack).TakeLast(100).ToList() });
    public List<PendingCommandAck> PendingAcks() => file.Read().Acks;
    public void RemoveAck(string commandId) => file.Update(s => s with { Acks = s.Acks.Where(a => a.CommandId != commandId).ToList() });
    public bool IsCommandHandled(string commandId) => file.Read().HandledCommands.Contains(commandId);
    public bool MarkCommandHandled(string commandId)
    {
        var first = false;
        file.Update(s =>
        {
            first = !s.HandledCommands.Contains(commandId);
            return first ? s with { HandledCommands = s.HandledCommands.Append(commandId).TakeLast(100).ToList() } : s;
        });
        return first;
    }
    public string? LastSsid() => file.Read().LastSsid;
    public void SetLastSsid(string ssid) => file.Update(s => s with { LastSsid = ssid });
    public string? AppsSignature() => file.Read().AppsSignature;
    public void SetAppsSignature(string signature) => file.Update(s => s with { AppsSignature = signature, AppsSyncedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() });
    public long AppsSyncedAt() => file.Read().AppsSyncedAt;
    public long LastLocationAt() => file.Read().LastLocationAt;
    public void SetLastLocationAt(long at) => file.Update(s => s with { LastLocationAt = at });
    public AutoLocationFix? LastAutoLocation() => file.Read().LastAutoLocation;
    public void SetLastAutoLocation(AutoLocationFix fix) => file.Update(s => s with { LastAutoLocation = fix });
    public long AckRetryAt() => file.Read().AckRetryAt;
    public void SetAckRetryAt(long at) => file.Update(s => s with { AckRetryAt = Math.Max(0, at) });
    public long EventRetryAt() => file.Read().EventRetryAt;
    public void ScheduleEventRetry(long nowMillis, long? delayMillis = null) =>
        file.Update(s => s with
        {
            EventRetryAt = nowMillis + (delayMillis ?? s.EventBackoffMillis),
            EventBackoffMillis = Math.Min(30 * 60_000, s.EventBackoffMillis * 2)
        });
    public void ResetEventRetry() => file.Update(s => s with { EventRetryAt = 0, EventBackoffMillis = 30_000 });
    public void Clear() => file.Clear();
}
