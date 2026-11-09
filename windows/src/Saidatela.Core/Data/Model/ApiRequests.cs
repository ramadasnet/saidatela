namespace Saidatela.Core.Data.Model;

/// <summary>Device API request and response bodies (docs/device-api.md).</summary>
public record PairRequest(string Code, string Name, string Model, string OsVersion, string AppVersion, string Platform = "windows", string? PushToken = null);
public record PairResponse(string DeviceToken, DeviceState State);
public record HeartbeatRequest(string Date, int UsedSecondsToday)
{
    public string? ForegroundApp { get; init; }
    public int? BatteryLevel { get; init; }
    public NetworkInfo? Network { get; init; }
    public VpnInfo? Vpn { get; init; }
    public ProtectionReport? Protection { get; init; }
    public string? AppVersion { get; init; }
    public string? OsVersion { get; init; }
    public List<AppUsageEntry>? AppUsage { get; init; }
    public List<string>? MissingPermissions { get; init; }
}
public record AppUsageEntry(string AppId, int UsedSeconds);
public record NetworkInfo(string Type, string? Ssid = null);
public record VpnInfo(bool Active, string? Name = null);
public record ProtectionReport(bool Active, string? ReactivateAt = null);
public record DeviceEvent(string Type, string At)
{
    public Dictionary<string, string?> Data { get; init; } = [];
    public const string WifiConnected = "wifi_connected";
    public const string VpnConnected = "vpn_connected";
    public const string ProtectionDisabled = "protection_disabled";
    public const string ProtectionEnabled = "protection_enabled";
}
public record EventsRequest(List<DeviceEvent> Events);
public record EventsResponse(int Accepted = 0);
public record InstalledApp(string AppId, string Name, string? Version = null);
public record AppsRequest(List<InstalledApp> Apps);
public record AppsResponse
{
    public int Count { get; init; }
    public List<string> Installed { get; init; } = [];
}
public record LocationRequest(double Latitude, double Longitude, string At, double? AccuracyMeters = null, string Trigger = "manual", string? Address = null);
public record PushTokenRequest(string Token, string Provider = "fcm");
public record ProtectionRequest(bool Active, string Method, int? ReactivateAfterMinutes = null);
public record ProtectionResponse(ProtectionState Protection);
public record CommandAckRequest(string Result, string? Error = null);
public record PendingCommandAck(string CommandId, string Result, string? Error = null);
public record TimeRequestBody(int Minutes);
public record TimeRequest(string Id = "", string ChildId = "", string DeviceId = "", string Date = "", int Minutes = 0, string Status = "pending", string? CreatedAt = null, string? DecidedAt = null);
public record CurrentTimeRequestResponse(TimeRequest? Request = null);
/// <summary><c>Ignored</c> is set by POST /api/device/location when an automatic fix was dropped by the server policy.</summary>
public record OkResponse(bool Ok = true, bool Ignored = false, string? Reason = null);
public record ApiErrorBody(int StatusCode = 0, string StatusMessage = "", string? Message = null);
