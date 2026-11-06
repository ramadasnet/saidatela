using Saidatela.Core.Data.Model;
using Saidatela.Core.Data.Store;
using Saidatela.Core.Ipc;

namespace Saidatela.Core.Domain;

public record KillRequest(AgentIdentity Identity, ForegroundApp App);
public record TickResult(AgentView View, KillRequest? Close);

/// <summary>One global usage clock shared by all protected sessions; the service validates process identities.</summary>
public sealed class EnforcementController(StateStore states, UsageStore usage,
    Func<DateTimeOffset>? clock = null, Func<long>? monotonicClock = null)
{
    private readonly Func<DateTimeOffset> wall = clock ?? (() => DateTimeOffset.UtcNow);
    private readonly Func<long> monotonic = monotonicClock ?? (() => Environment.TickCount64);
    private readonly PolicyEngine policy = new();
    private readonly object gate = new();
    private readonly Dictionary<string, long> appMillis = [];
    private readonly Dictionary<string, (long At, bool Counts)> activity = [];
    private readonly Dictionary<string, ForegroundApp> activeBlocks = [];
    private string date = "";
    private long usedMillis;
    private long? lastTick;
    private long lastPersist;
    private int anchor;

    private void Restore(DeviceState state)
    {
        var today = TimeRules.FormatDate(DateOnly.FromDateTime(TimeRules.Now(state.Timezone, wall()).DateTime));
        if (date == today) return;
        var stored = usage.Read();
        date = today;
        usedMillis = stored.Date == date ? stored.UsedSeconds * 1000L : 0;
        anchor = stored.Date == date ? stored.LocalUsedAtSync : 0;
        appMillis.Clear();
        if (stored.Date == date) foreach (var (id, seconds) in stored.AppSeconds) appMillis[id] = seconds * 1000L;
        lastTick = null;
        activity.Clear();
        Persist();
    }

    public AllowanceCalculator.EffectiveAllowance? Allowance()
    {
        lock (gate)
        {
            if (states.Current is not { } state) return null;
            Restore(state);
            return AllowanceCalculator.Effective(state, TimeRules.ParseDate(date)!.Value, date, (int)(usedMillis / 1000), anchor);
        }
    }

    public TickResult Tick(AgentIdentity identity, TickRequest tick, bool paired)
    {
        lock (gate)
        {
            var state = states.Current;
            if (!paired || state is null) return new(new AgentView { IsAdminAccount = identity.IsAdmin }, null);
            Restore(state);
            var now = TimeRules.Now(state.Timezone, wall());
            var allowance = Allowance()!;
            var foreground = tick.Foreground;
            var decision = foreground is null ? null : policy.Evaluate(new(state, now, foreground.AppId, allowance.RemainingSeconds, allowance.Window));
            if (!identity.IsAdmin)
            {
                var instant = monotonic();
                var counts = !tick.Locked && tick.IdleSeconds < BuildConfig.IdleThresholdSeconds && decision is Decision.Allow { CountsUsage: true } && foreground is not null;
                activity[identity.Key] = (instant, counts);
                var elapsed = lastTick is { } previous ? Math.Clamp(instant - previous, 0, 5000) : 0;
                if (counts)
                {
                    usedMillis += elapsed;
                    appMillis[foreground!.AppId] = appMillis.GetValueOrDefault(foreground.AppId) + elapsed;
                }
                // A locked/idle second session must not steal the active session's accounting interval.
                if (counts || !activity.Values.Any(s => s.Counts && instant - s.At < 5000)) lastTick = instant;
                if (instant - lastPersist >= 10_000) Persist();
            }
            allowance = Allowance()!;
            if (foreground is not null) decision = policy.Evaluate(new(state, now, foreground.AppId, allowance.RemainingSeconds, allowance.Window));
            var deviceBlock = policy.IsDeviceBlocked(state, now, allowance.Window);
            AgentBlock? block = null;
            KillRequest? close = null;
            if (!identity.IsAdmin && !tick.Locked)
            {
                if (decision is Decision.Block denied && foreground is not null)
                {
                    activeBlocks[identity.Key] = foreground;
                    block = new(denied.Reason, true, foreground.Name, foreground.AppId);
                    close = new(identity, foreground);
                }
                else
                {
                    var exempt = foreground is null || foreground.AppId == "saidatela.exe" || PolicyInput.DefaultExemptPackages.Contains(foreground.AppId);
                    if (!exempt) activeBlocks.Remove(identity.Key);
                    if (activeBlocks.TryGetValue(identity.Key, out var active))
                    {
                        if (policy.Evaluate(new(state, now, active.AppId, allowance.RemainingSeconds, allowance.Window)) is Decision.Block retained)
                            block = new(retained.Reason, false, active.Name, active.AppId);
                        else activeBlocks.Remove(identity.Key);
                    }
                    if (deviceBlock is { } reason) block ??= new(reason, false);
                }
            }
            return new(new AgentView
            {
                Paired = true,
                IsAdminAccount = identity.IsAdmin,
                OnboardingStep = states.ReadOnboardingStep(),
                ChildName = state.Device.ChildName,
                DeviceName = state.Device.Name,
                Timezone = state.Timezone,
                Allowance = allowance,
                Protection = new(state.Protection.Active, state.Protection.ReactivateAt),
                GuardianCodeDigits = state.GuardianCode?.Digits ?? 8,
                Block = block,
                ProtectionIncomplete = identity.IsAdmin,
                ActiveSchedules = TimeRules.ActiveSchedules(state.Config, now).Select(s => s.Name).ToList(),
                ExtraTimePresets = state.Config.ExtraTimePresets,
                Bonuses = state.Bonuses
            }, close);
        }
    }

    public bool StillBlocked(KillRequest request)
    {
        lock (gate)
        {
            if (request.Identity.IsAdmin || states.Current is not { } state) return false;
            var a = Allowance()!;
            return policy.Evaluate(new(state, TimeRules.Now(state.Timezone, wall()), request.App.AppId, a.RemainingSeconds, a.Window)) is Decision.Block;
        }
    }

    public void Persist()
    {
        lock (gate)
        {
            if (date.Length == 0) return;
            usage.SetUsedSeconds(date, (int)(usedMillis / 1000), appMillis.ToDictionary(p => p.Key, p => (int)(p.Value / 1000)));
            lastPersist = monotonic();
        }
    }

    public void MarkSynced(DeviceState state, int? sentSeconds = null, string? sentDate = null)
    {
        lock (gate)
        {
            Restore(state);
            if (state.Allowance.Date != date || sentDate is not null && sentDate != date) return;
            Persist();
            anchor = sentSeconds ?? (int)(usedMillis / 1000);
            usage.MarkSynced(date, anchor, state.Allowance.UsedSeconds);
        }
    }

    public void Clear() { lock (gate) { date = ""; usedMillis = 0; anchor = 0; appMillis.Clear(); activity.Clear(); activeBlocks.Clear(); lastTick = null; usage.Clear(); } }
}
