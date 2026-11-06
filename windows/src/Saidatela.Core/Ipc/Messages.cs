using System.Text.Json;
using Saidatela.Core.Data.Model;
using Saidatela.Core.Domain;

namespace Saidatela.Core.Ipc;

/// <summary>Named-pipe envelopes. Payloads are decoded using the request type by the service.</summary>
public record IpcRequest(string Id, string Type, JsonElement Payload);
public record IpcResponse(string Id, bool Ok, JsonElement? Payload = null, string? Error = null);
public record ForegroundApp(string AppId, string Name, int Pid, long Hwnd);
public record TickRequest(ForegroundApp? Foreground, double IdleSeconds, bool Locked, string Language, List<string>? MissingPermissions = null);
public record PairIpcRequest(string Code, string? ApiBaseUrl = null, string? Name = null);
public record SetOnboardingStepRequest(string Step);
public record SetPinRequest(string Pin, string? ParentToken = null);
public record ClearPinRequest(string ParentToken);
public record UnlockWithPinRequest(string Pin, int Minutes, string Purpose);
public record UnlockWithCodeRequest(string Code, string Purpose, int? Minutes = null);
public record UnlockResponse(string? ParentToken = null);
public record LeaveParentAreaRequest(string ParentToken);
public record RequestTimeRequest(int Minutes);
public record CurrentTimeRequest;
public record HeartbeatIpcRequest;
public record SyncNowRequest(string ParentToken);
public record LocationResultRequest(string CommandId, double? Latitude = null, double? Longitude = null, double? AccuracyMeters = null, string? Error = null);
public record ReactivateRequest;
public record AgentBlock(BlockReason Reason, bool Close, string? AppName = null, string? AppId = null);
public record AgentNotification(string Kind, string? Title = null)
{
    public Dictionary<string, string?> Args { get; init; } = [];
}

/// <summary>Per-tick projection returned to the desktop agent.</summary>
public record AgentView
{
    public bool Paired { get; init; }
    public string OnboardingStep { get; init; } = "permissions";
    public bool IsAdminAccount { get; init; }
    public string ChildName { get; init; } = "";
    public string DeviceName { get; init; } = "";
    public string Timezone { get; init; } = "UTC";
    public AllowanceCalculator.EffectiveAllowance? Allowance { get; init; }
    public List<string> ActiveSchedules { get; init; } = [];
    public ProtectionReport Protection { get; init; } = new(true);
    public bool ProtectionIncomplete { get; init; }
    public bool HasPin { get; init; }
    public AgentBlock? Block { get; init; }
    public List<AgentNotification> Notifications { get; init; } = [];
    public string? LocateCommandId { get; init; }
    public List<int> ExtraTimePresets { get; init; } = [];
    public TimeRequest? TimeRequest { get; init; }
}
