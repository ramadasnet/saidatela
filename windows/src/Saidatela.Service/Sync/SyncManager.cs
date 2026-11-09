using Saidatela.Core;
using Saidatela.Core.Data.Api;
using Saidatela.Core.Data.Model;
using Saidatela.Core.Data.Store;
using Saidatela.Core.Domain;
using Saidatela.Core.Sync;
using Saidatela.Service.System;

namespace Saidatela.Service.Sync;

/// <summary>The caller serializes network work; ticks and the offline reactivation timer remain independent.</summary>
internal sealed class SyncManager(DeviceApi api, SecureStore secure, StateStore states, UsageStore usage,
    QueueStore queue, EnforcementController enforcement, AppInventory inventory, Func<string?> foreground,
    Func<List<string>?> missingPermissions,
    Func<DeviceState, int?, string?, CancellationToken, Task> apply)
{
    private long changedAt;
    private string? candidateSignature;
    internal long HeartbeatRetryAt { get; private set; }
    internal long LastHeartbeat { get; private set; }

    internal async Task Heartbeat(CancellationToken ct)
    {
        enforcement.Allowance();
        enforcement.Persist();
        var local = usage.Read();
        var network = NetworkMonitor.Snapshot();
        var protection = states.Current?.Protection;
        var privacyMode = states.Current?.Config.PrivacyMode == true;
        var state = await api.Heartbeat(new(local.Date, local.UsedSeconds)
        {
            ForegroundApp = foreground(),
            BatteryLevel = DeviceInfoProvider.BatteryLevel(),
            Network = privacyMode ? null : network.Network,
            Vpn = privacyMode ? null : network.Vpn,
            Protection = protection is null ? null : new(protection.Active, protection.ReactivateAt),
            AppVersion = DeviceInfoProvider.AppVersion,
            OsVersion = DeviceInfoProvider.OsVersion,
            AppUsage = local.AppSeconds.Select(p => new AppUsageEntry(p.Key, p.Value)).ToList(),
            MissingPermissions = missingPermissions()
        }, ct);
        LastHeartbeat = Environment.TickCount64;
        HeartbeatRetryAt = 0;
        // Anchor to the sent snapshot, not ticks accrued while the HTTP request was in flight.
        await apply(state, local.UsedSeconds, local.Date, ct);
    }
    internal async Task UseBonus(CancellationToken ct)
    {
        // Keep the last heartbeat anchor: the returned usage is the server's view as of that heartbeat.
        var local = usage.Read();
        await apply(await api.UseBonus(ct), local.LocalUsedAtSync, local.Date, ct);
    }
    internal void PostponeHeartbeat(int seconds) => HeartbeatRetryAt = Environment.TickCount64 + Math.Max(1, seconds) * 1000L;

    internal async Task SyncApps(bool force, CancellationToken ct)
    {
        var apps = inventory.Collect();
        var signature = AppInventory.Signature(apps);
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if (signature != candidateSignature) { candidateSignature = signature; changedAt = now; }
        var stale = now - queue.AppsSyncedAt() >= BuildConfig.AppsSyncHours * 3_600_000L;
        if (!force && !stale && (signature == queue.AppsSignature() || now - changedAt < 60_000)) return;
        await api.PutApps(new(apps), ct);
        queue.SetAppsSignature(signature);
    }

    internal void Complete(DeviceCommand command, CommandAckRequest result)
    {
        if (!secure.Paired) return;
        var handled = queue.IsCommandHandled(command.Id);
        var queued = queue.PendingAcks().FirstOrDefault(a => a.CommandId == command.Id);
        var decision = CommandAckPolicy.Decide(handled, queued, result);
        if (decision.MarkHandled) queue.MarkCommandHandled(command.Id);
        if (decision.ReplaceQueuedAck) queue.EnqueueAck(new(command.Id, decision.Ack.Result, decision.Ack.Error));
    }

    internal async Task FlushAcks(CancellationToken ct)
    {
        if (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() < queue.AckRetryAt()) return;
        foreach (var ack in queue.PendingAcks())
        {
            try { await api.AckCommand(ack.CommandId, new(ack.Result, ack.Error), ct); queue.RemoveAck(ack.CommandId); }
            catch (ApiException e) when (!e.IsUnauthorized)
            {
                if (e.StatusCode == 429) { queue.SetAckRetryAt(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + (e.RetryAfterSeconds ?? 60) * 1000L); return; }
                if (e.StatusCode is >= 400 and < 500) queue.RemoveAck(ack.CommandId);
                else { queue.SetAckRetryAt(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 30_000); return; }
            }
            catch (HttpRequestException) { queue.SetAckRetryAt(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 30_000); return; }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested) { queue.SetAckRetryAt(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 30_000); return; }
        }
        queue.SetAckRetryAt(0);
    }
}
