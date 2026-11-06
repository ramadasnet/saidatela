using Saidatela.Core.Data.Api;
using Saidatela.Core.Data.Model;
using Saidatela.Core.Data.Store;
using Saidatela.Core.Domain;

namespace Saidatela.Service.Sync;

internal sealed class ProtectionManager(DeviceApi api, StateStore states)
{
    private readonly object gate = new();
    /// <summary>Verifies the guardian code offline, pauses locally and queues the report atomically.</summary>
    internal void DisableWithGuardianCode(string code, int minutes, ParentAccess parents)
    {
        if (minutes is not (10 or 60 or 1440)) throw new ArgumentException("invalid_duration");
        lock (gate)
        {
            if (states.Current?.GuardianCode is not { } config) throw new InvalidOperationException("guardian_code_missing");
            var now = DateTimeOffset.UtcNow;
            var counter = parents.VerifyGuardianCode(() => GuardianCode.Verify(config, code, now.ToUnixTimeSeconds(), states.GuardianCodeCounter()));
            states.ApplyLocalProtection(new(false, now.ToString("O"), "code", now.AddMinutes(minutes).ToString("O")), new(false, "code", minutes), counter);
            states.ResetProtectionRetry();
        }
    }
    internal void Reactivate(string method)
    {
        lock (gate)
        {
            if (states.Current is not { Protection.Active: false }) return;
            states.ApplyLocalProtection(new(), new(true, method));
            states.ResetProtectionRetry();
        }
    }
    internal void ReactivateIfDue()
    {
        lock (gate)
        {
            if (states.Current is { Protection.Active: false } state && TimeRules.ParseInstant(state.Protection.ReactivateAt) is { } due && due <= DateTimeOffset.UtcNow)
                Reactivate("auto");
        }
    }
    internal async Task Flush(CancellationToken ct)
    {
        var pending = states.PeekPendingProtection();
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if (pending is null || now < states.ProtectionRetryAt()) return;
        try
        {
            await api.ReportProtection(pending.Request, ct);
            states.ClearPendingProtectionIf(pending.Generation);
            states.ResetProtectionRetry();
        }
        catch (ApiException e) when (!e.IsUnauthorized)
        {
            if (e.StatusCode is >= 400 and < 500 && e.StatusCode != 429) states.ClearPendingProtectionIf(pending.Generation);
            else states.ScheduleProtectionRetry(now, e.StatusCode == 429 ? (e.RetryAfterSeconds ?? 60) * 1000L : null);
        }
        catch (HttpRequestException) { states.ScheduleProtectionRetry(now); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { states.ScheduleProtectionRetry(now); }
    }
}
