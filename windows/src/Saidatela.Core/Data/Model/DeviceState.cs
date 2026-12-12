using System.Text.Json.Nodes;

namespace Saidatela.Core.Data.Model;

/// <summary>Full device state returned by the server and cached for offline enforcement.</summary>
public record DeviceState
{
    public string Revision { get; init; } = "";
    public string ServerTime { get; init; } = "";
    public string Timezone { get; init; } = "UTC";
    public DeviceInfo Device { get; init; } = new();
    public ProtectionState Protection { get; init; } = new();
    public bool Restricted { get; init; } = true;
    public Allowance Allowance { get; init; } = new();
    public TimeWindow? Window { get; init; }
    public DeviceConfig Config { get; init; } = new();
    public List<DeviceCommand> Commands { get; init; } = [];
    public string? AllowAllAppsUntil { get; init; }
    /// <summary>Manual block by the guardians: the whole device is blocked while <see cref="ForceBlockedUntil"/> is null or still ahead.</summary>
    public bool ForceBlocked { get; init; }
    /// <summary>ISO instant when the manual block lifts on its own (the next planned schedule); null until manually unblocked.</summary>
    public string? ForceBlockedUntil { get; init; }
    public GuardianCodeConfig? GuardianCode { get; init; }
    public BonusStatus? Bonuses { get; init; }
}

public record DeviceInfo(string Id = "", string Name = "", string Platform = "windows", string ChildId = "", string ChildName = "");
public record ProtectionState(bool Active = true, string? DisabledAt = null, string? DisabledBy = null, string? ReactivateAt = null);
public record Allowance(string Date = "", int? DailyLimitSeconds = null, int ExtraSeconds = 0, int UsedSeconds = 0, int? RemainingSeconds = null, bool Holiday = false);
public record TimeWindow(string Start, string End);
/// <summary>Guardian code (TOTP) parameters. The secret is private: never show or log it.</summary>
public record GuardianCodeConfig(string Secret = "", int Digits = 8, int PeriodSeconds = 60, int ToleranceSteps = 3);
/// <summary>Self-service time bonuses configured by the guardians; <c>Period</c> is "week" or "month".
/// <c>TimeRequests</c> is false when the guardians turned off "Ask for more time" while bonuses are on.</summary>
public record BonusConfig(int Count = 0, string Period = "month", int Minutes = 0, int MaxPerDay = 0, bool TimeRequests = true);
/// <summary>Live time bonus counters of the child, computed by the server across all devices.
/// <c>TimeRequests</c> is false when the guardians turned off "Ask for more time" while bonuses are on.</summary>
public record BonusStatus(int Count = 0, string Period = "month", int Minutes = 0, int MaxPerDay = 0, string PeriodStart = "", string PeriodEnd = "",
    int UsedInPeriod = 0, int UsedToday = 0, int Remaining = 0, int AvailableToday = 0, bool TimeRequests = true);

/// <summary>Weekly configuration used when the cached allowance belongs to a previous day.</summary>
public record DeviceConfig
{
    /// <summary>Disables automatic location collection and non-critical timeline events.</summary>
    public bool PrivacyMode { get; init; }
    public bool AutoLocation { get; init; }
    public Dictionary<string, int?> DailyLimitMinutes { get; init; } = [];
    public Dictionary<string, TimeWindow?> Windows { get; init; } = [];
    public HolidayConfig? Holiday { get; init; }
    public List<AppPolicy> Apps { get; init; } = [];
    public SystemPolicy System { get; init; } = new();
    public NextDnsConfig? NextDns { get; init; }
    public List<Schedule> Schedules { get; init; } = [];
    public List<int> ExtraTimePresets { get; init; } = [];
    public BonusConfig? Bonuses { get; init; }
}
public record HolidayConfig(bool Enabled = false, string? StartDate = null, string? EndDate = null, int? DailyLimitMinutes = null, TimeWindow? Window = null);
public record AppPolicy(string AppId, string Policy)
{
    public const string AllowAlways = "allow_always";
    public const string Block = "block";
}
public record SystemPolicy(bool SettingsBlocked = false, bool StoreBlocked = false);
public record NextDnsConfig(bool Enabled = false, string? Code = null);
public record Schedule
{
    public string Id { get; init; } = "";
    public string Name { get; init; } = "";
    public List<string> Days { get; init; } = [];
    public string Start { get; init; } = "";
    public string End { get; init; } = "";
    public string Action { get; init; } = "";
    public List<string> Apps { get; init; } = [];
    public const string AllowOnly = "allow_only";
    public const string BlockAll = "block_all";
}
public record DeviceCommand(string Id, string Type)
{
    public JsonObject Payload { get; init; } = new();
    public string CreatedAt { get; init; } = "";
    public const string Locate = "locate";
    public const string Sync = "sync";
    public const string ExtraTime = "extra_time";
    public const string Reactivate = "reactivate";
}
