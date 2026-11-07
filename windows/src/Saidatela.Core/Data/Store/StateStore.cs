using Saidatela.Core.Data.Model;

namespace Saidatela.Core.Data.Store;

public record StoredPendingProtection(long Generation, ProtectionRequest Request);
public record StoredState
{
    public DeviceState? State { get; init; }
    public long SavedAt { get; init; }
    public string OnboardingStep { get; init; } = StateStore.StepPermissions;
    public StoredPendingProtection? Pending { get; init; }
    public long Generation { get; init; }
    public long ProtectionRetryAt { get; init; }
    public long ProtectionBackoffMillis { get; init; } = 30_000;
    public long? GuardianCodeCounter { get; init; }
}

/// <summary>Cached state and local protection reports share one atomic file to prevent lost guardian code pauses.</summary>
public sealed class StateStore(string directory)
{
    private readonly JsonFile<StoredState> file = new(directory, "state.json");
    public const string StepPermissions = "permissions", StepDone = "done";
    public DeviceState? Current => Read();
    public DeviceState? Read() => file.Read().State;
    public void Save(DeviceState state) => file.Update(s => s with { State = state, SavedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() });
    public DeviceState SaveServerState(DeviceState server)
    {
        var stored = server;
        file.Update(s =>
        {
            stored = s.Pending is not null && s.State is not null ? server with { Protection = s.State.Protection } : server;
            return s with { State = stored, SavedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() };
        });
        return stored;
    }
    public void UpdateProtection(ProtectionState protection) =>
        file.Update(s => s.State is null ? s : s with { State = s.State with { Protection = protection } });
    public long ApplyLocalProtection(ProtectionState protection, ProtectionRequest pending, long? guardianCodeCounter = null)
    {
        long generation = 0;
        file.Update(s =>
        {
            generation = s.Generation + 1;
            return s with
            {
                State = s.State is null ? null : s.State with { Protection = protection },
                Pending = new(generation, pending),
                Generation = generation,
                GuardianCodeCounter = guardianCodeCounter ?? s.GuardianCodeCounter,
                SavedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
            };
        });
        return generation;
    }
    public ProtectionRequest? PendingProtection() => PeekPendingProtection()?.Request;
    public StoredPendingProtection? PeekPendingProtection() => file.Read().Pending;
    public void ClearPendingProtection() => file.Update(s => s with { Pending = null });
    public void ClearPendingProtectionIf(long generation) =>
        file.Update(s => s.Pending?.Generation == generation ? s with { Pending = null } : s);
    public long ProtectionRetryAt() => file.Read().ProtectionRetryAt;
    public void SetProtectionRetryAt(long at) => file.Update(s => s with { ProtectionRetryAt = Math.Max(0, at) });
    public void ScheduleProtectionRetry(long nowMillis, long? delayMillis = null) =>
        file.Update(s => s with
        {
            ProtectionRetryAt = nowMillis + (delayMillis ?? s.ProtectionBackoffMillis),
            ProtectionBackoffMillis = Math.Min(30 * 60_000, s.ProtectionBackoffMillis * 2)
        });
    public void ResetProtectionRetry() => file.Update(s => s with { ProtectionRetryAt = 0, ProtectionBackoffMillis = 30_000 });
    public long? GuardianCodeCounter() => file.Read().GuardianCodeCounter;
    // Legacy steps (the removed "pin" step) count as finished onboarding.
    public string ReadOnboardingStep() => file.Read().OnboardingStep == StepPermissions ? StepPermissions : StepDone;
    public void SetOnboardingStep(string step) => file.Update(s => s with { OnboardingStep = step });
    public long LastSyncAt() => file.Read().SavedAt;
    public void Clear() => file.Clear();
}
