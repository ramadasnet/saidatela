using Saidatela.Core.Data.Model;

namespace Saidatela.Core.Domain;

public enum BlockReason { OutsideWindow, Schedule, AppBlocked, SettingsBlocked, StoreBlocked, TimeUp, ProtectedScreen, ProtectionIncomplete, ManualBlock }
public abstract record Decision
{
    public sealed record Allow(bool CountsUsage) : Decision;
    public sealed record Block(BlockReason Reason) : Decision;
}

/// <summary>All inputs are supplied by the caller; defaults are Windows executable names.</summary>
public record PolicyInput(DeviceState State, DateTimeOffset Now, string PackageName, int? RemainingSeconds, TimeWindow? Window)
{
    public string OwnPackage { get; init; } = "saidatela.exe";
    public IReadOnlySet<string> LauncherPackages { get; init; } = new HashSet<string>();
    public IReadOnlySet<string> SettingsPackages { get; init; } = DefaultSettingsPackages;
    public IReadOnlySet<string> StorePackages { get; init; } = DefaultStorePackages;
    public IReadOnlySet<string> ExemptPackages { get; init; } = DefaultExemptPackages;
    public static IReadOnlySet<string> DefaultSettingsPackages { get; } = new HashSet<string>
        { "systemsettings.exe", "control.exe", "mmc.exe", "regedit.exe", "systempropertiesadvanced.exe" };
    public static IReadOnlySet<string> DefaultStorePackages { get; } = new HashSet<string> { "winstore.app.exe" };
    public static IReadOnlySet<string> DefaultExemptPackages { get; } = new HashSet<string>
    {
        "explorer.exe", "lockapp.exe", "logonui.exe", "consent.exe", "shellexperiencehost.exe",
        "startmenuexperiencehost.exe", "searchhost.exe", "searchapp.exe", "textinputhost.exe",
        "shellhost.exe", "applicationframehost.exe", "dwm.exe", "sihost.exe", "credentialuibroker.exe", "saidatela.service.exe"
    };
}

/// <summary>Enforcement precedence from the device API, including temporary allow-all windows and manual blocks.</summary>
public class PolicyEngine
{
    private static bool AllowAllAppsActive(DeviceState state, DateTimeOffset now) =>
        TimeRules.ParseInstant(state.AllowAllAppsUntil) is { } until && until > now;

    /// <summary>The guardians' manual block applies until <c>ForceBlockedUntil</c> passes (offline too); an unparseable instant keeps it (fail closed).</summary>
    public static bool ForceBlockActive(DeviceState state, DateTimeOffset now) =>
        state.ForceBlocked && (state.ForceBlockedUntil is null || TimeRules.ParseInstant(state.ForceBlockedUntil) is not { } until || until > now);

    public Decision Evaluate(PolicyInput input)
    {
        var state = input.State;
        var pkg = input.PackageName;
        var policy = state.Config.Apps.FirstOrDefault(a => a.AppId == pkg)?.Policy;
        var allowAlways = policy == AppPolicy.AllowAlways;
        if (pkg == input.OwnPackage || input.LauncherPackages.Contains(pkg) || input.ExemptPackages.Contains(pkg))
            return new Decision.Allow(false);
        if (!state.Protection.Active || !state.Restricted) return new Decision.Allow(!allowAlways);
        if (ForceBlockActive(state, input.Now)) return new Decision.Block(BlockReason.ManualBlock);
        if (!TimeRules.IsInsideWindow(input.Window, TimeOnly.FromDateTime(input.Now.DateTime)))
            return new Decision.Block(BlockReason.OutsideWindow);
        var allowAll = AllowAllAppsActive(state, input.Now);
        var schedules = allowAll ? [] : TimeRules.ActiveSchedules(state.Config, input.Now);
        if (schedules.Any(s => s.Action == Schedule.BlockAll)) return new Decision.Block(BlockReason.Schedule);
        if (!allowAll && policy == AppPolicy.Block) return new Decision.Block(BlockReason.AppBlocked);
        var allowOnly = schedules.Where(s => s.Action == Schedule.AllowOnly).ToList();
        if (allowOnly.Count > 0 && !allowOnly.Any(s => s.Apps.Contains(pkg))) return new Decision.Block(BlockReason.Schedule);
        if (state.Config.System.SettingsBlocked && input.SettingsPackages.Contains(pkg)) return new Decision.Block(BlockReason.SettingsBlocked);
        if (!allowAll && state.Config.System.StoreBlocked && input.StorePackages.Contains(pkg)) return new Decision.Block(BlockReason.StoreBlocked);
        if (!allowAlways && input.RemainingSeconds is <= 0) return new Decision.Block(BlockReason.TimeUp);
        return new Decision.Allow(!allowAlways);
    }

    public BlockReason? IsDeviceBlocked(DeviceState state, DateTimeOffset now, TimeWindow? window)
    {
        if (!state.Protection.Active || !state.Restricted) return null;
        if (ForceBlockActive(state, now)) return BlockReason.ManualBlock;
        if (!TimeRules.IsInsideWindow(window, TimeOnly.FromDateTime(now.DateTime))) return BlockReason.OutsideWindow;
        return !AllowAllAppsActive(state, now) && TimeRules.ActiveSchedules(state.Config, now).Any(s => s.Action == Schedule.BlockAll)
            ? BlockReason.Schedule : null;
    }
}
