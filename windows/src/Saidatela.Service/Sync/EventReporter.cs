using Saidatela.Core.Data.Api;
using Saidatela.Core.Data.Model;
using Saidatela.Core.Data.Store;

namespace Saidatela.Service.Sync;

internal sealed class EventReporter(DeviceApi api, QueueStore queue, Func<bool> privacyMode)
{
    internal void Record(string type, Dictionary<string, string?> data) => queue.EnqueueEvent(new(type, DateTimeOffset.UtcNow.ToString("O")) { Data = data });
    internal async Task Flush(CancellationToken ct, bool force = false)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if (!force && now < queue.EventRetryAt()) return;
        var pending = queue.PendingEvents();
        if (privacyMode())
        {
            var suppressed = pending.Where(e => e.Type is DeviceEvent.WifiConnected or DeviceEvent.VpnConnected).ToList();
            if (suppressed.Count > 0) queue.RemoveEvents(suppressed);
            pending = pending.Where(e => e.Type is not (DeviceEvent.WifiConnected or DeviceEvent.VpnConnected)).ToList();
        }
        var batch = pending.Take(100).ToList();
        if (batch.Count == 0) return;
        try
        {
            await api.SendEvents(new(batch), ct);
            queue.RemoveEvents(batch);
            queue.ResetEventRetry();
        }
        catch (ApiException e) when (!e.IsUnauthorized)
        {
            if (e.StatusCode is >= 400 and < 500 && e.StatusCode != 429) queue.RemoveEvents(batch);
            else queue.ScheduleEventRetry(now, e.StatusCode == 429 ? (e.RetryAfterSeconds ?? 60) * 1000L : null);
        }
        catch (HttpRequestException) { queue.ScheduleEventRetry(now); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { queue.ScheduleEventRetry(now); }
    }
}
