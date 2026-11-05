using Saidatela.Core.Data.Api;
using Saidatela.Core.Data.Model;
using Saidatela.Core.Data.Store;
using Saidatela.Core.Domain;

namespace Saidatela.Service.Sync;

internal sealed class ProtectionManager(DeviceApi api, StateStore states)
{
    private readonly object gate = new();
    internal void DisableWithPin(int minutes)
    {
        if (minutes is not (10 or 60)) throw new ArgumentException("invalid_duration");
        lock (gate)
        {
            var now = DateTimeOffset.UtcNow;
            states.ApplyLocalProtection(new(false, now.ToString("O"), "pin", now.AddMinutes(minutes).ToString("O")), new(false, "pin", minutes));
            states.ResetProtectionRetry();
        }
    }
    internal async Task DisableWithCode(string code, int? minutes, CancellationToken ct)
    {
        if (minutes is not (null or 10 or 60 or 1440)) throw new ArgumentException("invalid_duration");
        if (string.IsNullOrWhiteSpace(code)) throw new ArgumentException("invalid_code");
        var response = await api.Deactivate(new(code.Trim().ToUpperInvariant(), minutes), ct);
        lock (gate)
        {
            states.ClearPendingProtection();
            states.UpdateProtection(response.Protection);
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
