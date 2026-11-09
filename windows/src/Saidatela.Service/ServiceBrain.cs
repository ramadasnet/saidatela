using System.Collections.Concurrent;
using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Saidatela.Core;
using Saidatela.Core.Data.Api;
using Saidatela.Core.Data.Model;
using Saidatela.Core.Data.Store;
using Saidatela.Core.Domain;
using Saidatela.Core.Ipc;
using Saidatela.Service.Dns;
using Saidatela.Service.Native;
using Saidatela.Service.Sync;
using Saidatela.Service.System;

namespace Saidatela.Service;

internal record SessionTick(AgentIdentity Identity, TickRequest Tick, long At);
internal sealed record PendingLocate(DeviceCommand Command, long Deadline)
{
    internal string? Agent;
    internal LocationResultRequest? Result;
}

/// <summary>Service orchestration. Slow API calls never hold the tick or offline reactivation clocks.</summary>
internal sealed class ServiceBrain : IAsyncDisposable
{
    private readonly SecureStore secure;
    private readonly ILogger logger;
    private readonly StateStore states;
    private readonly UsageStore usage;
    private readonly QueueStore queue;
    private readonly EnforcementController enforcement;
    private readonly ParentAccess parents = new();
    private readonly AppInventory inventory;
    private readonly DeviceApi api;
    private readonly DnsManager dns;
    private readonly EventReporter events;
    private readonly ProtectionManager protection;
    private readonly SyncManager sync;
    private readonly SemaphoreSlim calls = new(1);
    private readonly object tickGate = new();
    private readonly ConcurrentDictionary<string, SessionTick> sessions = new();
    private readonly ConcurrentDictionary<string, Task> kills = new();
    private readonly CancellationTokenSource lifetime = new();
    private readonly List<AgentNotification> notifications = [];
    private readonly Dictionary<string, PendingLocate> locations = [];
    private readonly ConcurrentQueue<LocationResultRequest> automaticLocations = new();
    private TimeRequest? timeRequest;
    private static readonly HashSet<string> AgentPermissionIds = ["location", "notifications"];
    private string language = "en";
    private string? lastVpn;
    private string? networkSignature;
    private int networkChanged = 1, forceHeartbeat = 1;
    private bool activeProtectedSession;
    private bool automaticLocationBlocked;
    private long lastHeartbeatAttempt, lastAppsAttempt, lastUsageMinute = -1;

    internal ServiceBrain(SecureStore secure, ILogger logger)
    {
        this.secure = secure;
        this.logger = logger;
        states = new(secure.DirectoryPath); usage = new(secure.DirectoryPath); queue = new(secure.DirectoryPath);
        enforcement = new(states, usage);
        inventory = new(secure.DirectoryPath);
        api = new(() => secure.BaseUrl, () => secure.Read().Token, languageProvider: () => language,
            appVersionProvider: () => DeviceInfoProvider.AppVersion, osVersionProvider: () => DeviceInfoProvider.OsVersion);
        dns = new(secure.DirectoryPath, logger);
        events = new(api, queue, () => states.Current?.Config.PrivacyMode == true); protection = new(api, states);
        sync = new(api, secure, states, usage, queue, enforcement, inventory,
            () => sessions.Values.Where(s => !s.Identity.IsAdmin && !s.Tick.Locked && Environment.TickCount64 - s.At < 5000).OrderByDescending(s => s.At).FirstOrDefault()?.Tick.Foreground?.AppId,
            MissingPermissions,
            ApplyState);
        api.Unauthorized += Unlink;
    }

    internal async Task Start(CancellationToken ct)
    {
        await dns.Restore(ct);
        enforcement.Allowance();
        protection.ReactivateIfDue();
        await ConfigureDns(ct);
    }
    internal void NetworkChanged() => Interlocked.Exchange(ref networkChanged, 1);

    internal async Task Run(CancellationToken ct)
    {
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(ct, lifetime.Token);
        var work = Work(linked.Token);
        var watchdog = Watchdog(linked.Token);
        await Task.WhenAny(work, watchdog);
        await linked.CancelAsync();
        await Task.WhenAll(work, watchdog);
    }

    private async Task Watchdog(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(3));
        try
        {
            do
            {
                protection.ReactivateIfDue();
                ExpireLocations();
                try
                {
                    var active = WindowsNative.ActiveSessions();
                    activeProtectedSession = active.Any(s => !s.IsAdmin && WindowsNative.SessionUnlocked(s.SessionId));
                    foreach (var session in active.Where(s => !s.IsAdmin))
                        if (!sessions.TryGetValue(session.Key, out var tick) || Environment.TickCount64 - tick.At > 5000) WindowsNative.LaunchAgent(session.SessionId);
                    foreach (var entry in sessions.Where(s => !active.Any(a => a.Key == s.Key)).ToArray()) sessions.TryRemove(entry.Key, out _);
                }
                catch (Exception e) when (e is global::System.ComponentModel.Win32Exception or InvalidOperationException)
                { logger.LogWarning(e, "Agent watchdog failed"); }
            } while (await timer.WaitForNextTickAsync(ct));
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { }
    }

    private async Task Work(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        try
        {
            do
            {
                await calls.WaitAsync(ct);
                try
                {
                    if (Interlocked.Exchange(ref networkChanged, 0) != 0)
                    {
                        var snapshot = NetworkMonitor.Snapshot();
                        var signature = NetworkMonitor.Signature(snapshot);
                        if (networkSignature != signature)
                        {
                            networkSignature = signature;
                            if (secure.Paired) RecordNetwork(snapshot);
                            Interlocked.Exchange(ref forceHeartbeat, 1);
                            await ConfigureDns(ct);
                        }
                    }
                    if (!secure.Paired) { await ConfigureDns(ct); continue; }
                    protection.ReactivateIfDue();
                    await FlushLocations(ct);
                    var now = Environment.TickCount64;
                    var a = enforcement.Allowance();
                    var minute = a?.UsedSeconds / 60;
                    if (a?.RemainingSeconds is < 900 && minute != lastUsageMinute) Interlocked.Exchange(ref forceHeartbeat, 1);
                    lastUsageMinute = minute ?? -1;
                    var active = activeProtectedSession || sessions.Values.Any(s => !s.Identity.IsAdmin && !s.Tick.Locked && now - s.At < 5000);
                    var interval = active ? BuildConfig.HeartbeatActiveSeconds * 1000L : BuildConfig.HeartbeatIdleMinutes * 60_000L;
                    var forced = Interlocked.Exchange(ref forceHeartbeat, 0) != 0;
                    if (forced && (now < sync.HeartbeatRetryAt || now - lastHeartbeatAttempt < 3000)) Interlocked.Exchange(ref forceHeartbeat, 1);
                    if (now >= sync.HeartbeatRetryAt && now - lastHeartbeatAttempt >= 3000 && (forced || now - sync.LastHeartbeat >= interval))
                    {
                        lastHeartbeatAttempt = now;
                        await sync.Heartbeat(ct);
                    }
                    await protection.Flush(ct);
                    ExpireLocations();
                    await sync.FlushAcks(ct);
                    await events.Flush(ct);
                    if (now - lastAppsAttempt >= 60_000)
                    {
                        lastAppsAttempt = now;
                        await sync.SyncApps(false, ct);
                    }
                }
                catch (ApiException e)
                {
                    if (e.StatusCode == 429) sync.PostponeHeartbeat(e.RetryAfterSeconds ?? 60);
                    else if (!e.IsUnauthorized) sync.PostponeHeartbeat(30);
                    logger.LogDebug("Device synchronization postponed ({Status})", e.StatusCode);
                }
                catch (Exception e) when (e is HttpRequestException or IOException or JsonException or global::System.ComponentModel.Win32Exception)
                { sync.PostponeHeartbeat(30); logger.LogWarning(e, "Device synchronization postponed"); }
                catch (OperationCanceledException) when (!ct.IsCancellationRequested) { sync.PostponeHeartbeat(30); }
                finally
                {
                    if (!secure.Paired) await ConfigureDns(CancellationToken.None);
                    calls.Release();
                }
            } while (await timer.WaitForNextTickAsync(ct));
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { }
    }

    private List<string>? MissingPermissions()
    {
        var now = Environment.TickCount64;
        var fresh = sessions.Values.Where(s => now - s.At < 5000).ToList();
        var children = fresh.Where(s => !s.Identity.IsAdmin).ToList();
        if (children.Count > 0)
        {
            var reports = children.Where(s => s.Tick.MissingPermissions is not null).ToList();
            return reports.Count == 0 ? null : reports.SelectMany(s => s.Tick.MissingPermissions!).Distinct().ToList();
        }
        var admins = fresh.Where(s => s.Identity.IsAdmin && s.Tick.MissingPermissions is not null).ToList();
        if (admins.Count == 0) return null;
        var missing = admins.SelectMany(s => s.Tick.MissingPermissions!).Distinct().ToList();
        missing.Add("standard_account");
        return missing;
    }

    private void RecordNetwork(NetworkSnapshot snapshot)
    {
        if (states.Current?.Config.PrivacyMode == true) return;
        if (snapshot.Network.Ssid is { } ssid && ssid != queue.LastSsid())
        {
            queue.SetLastSsid(ssid);
            events.Record(DeviceEvent.WifiConnected, new() { ["ssid"] = ssid });
        }
        if (snapshot.Vpn.Active && snapshot.Vpn.Name != lastVpn) events.Record(DeviceEvent.VpnConnected, new() { ["name"] = snapshot.Vpn.Name });
        lastVpn = snapshot.Vpn.Active ? snapshot.Vpn.Name : null;
    }

    private async Task ConfigureDns(CancellationToken ct)
    {
        try { await dns.Configure(secure.Paired ? states.Current?.Config.NextDns : null, ct); }
        catch (Exception e) when (e is IOException or InvalidOperationException or global::System.Net.Sockets.SocketException or OperationCanceledException)
        { logger.LogError(e, "DNS configuration incomplete"); }
    }

    private async Task ApplyState(DeviceState server, int? sentSeconds, string? sentDate, CancellationToken ct)
    {
        lock (tickGate)
        {
            states.SaveServerState(server with { Commands = [] });
            automaticLocationBlocked = false;
            enforcement.MarkSynced(server, sentSeconds, sentDate);
            protection.ReactivateIfDue();
        }
        await ConfigureDns(ct);
        foreach (var command in server.Commands)
        {
            if (queue.IsCommandHandled(command.Id)) { sync.Complete(command, new("ok")); continue; }
            try
            {
                switch (command.Type)
                {
                    case DeviceCommand.Locate:
                        lock (tickGate) locations.TryAdd(command.Id, new(command, Environment.TickCount64 + BuildConfig.LocationTimeoutSeconds * 1000L));
                        continue;
                    case DeviceCommand.Sync: break;
                    case DeviceCommand.ExtraTime:
                        var minutes = command.Payload["minutes"]?.GetValue<int>() ?? 0;
                        if (minutes > 0) lock (tickGate) notifications.Add(new("extra_time") { Args = new() { ["minutes"] = minutes.ToString(CultureInfo.InvariantCulture) } });
                        break;
                    case DeviceCommand.Reactivate: protection.Reactivate("manual"); break;
                    default: throw new InvalidOperationException("unknown_command");
                }
                sync.Complete(command, new("ok"));
            }
            catch (Exception e) when (e is InvalidOperationException or FormatException) { sync.Complete(command, new("failed", e.Message)); }
        }
    }

    private void ExpireLocations()
    {
        lock (tickGate)
        {
            foreach (var pending in locations.Values.Where(p => p.Result is null && p.Deadline <= Environment.TickCount64).ToArray())
            {
                locations.Remove(pending.Command.Id);
                sync.Complete(pending.Command, new("failed", "Location timed out"));
            }
        }
    }

    internal async Task<IpcResponse> Dispatch(AgentIdentity identity, IpcRequest request, CancellationToken ct)
    {
        try
        {
            if (request.Type == "tick") return Success(request.Id, Tick(identity, Decode<TickRequest>(request)));
            if (request.Type == "heartbeat")
            {
                if (!secure.Paired) throw new InvalidOperationException("not_paired");
                Interlocked.Exchange(ref forceHeartbeat, 1);
                return Success(request.Id, null);
            }
            if (request.Type == "locationResult")
            {
                var location = Decode<LocationResultRequest>(request);
                if (location.Trigger == "auto") AcceptAutomaticLocation(identity, location);
                else AcceptLocation(identity, location);
                return Success(request.Id, null);
            }
            await calls.WaitAsync(ct);
            try
            {
                if (request.Type != "pair" && !secure.Paired) throw new InvalidOperationException("not_paired");
                object? response = null;
                switch (request.Type)
                {
                    case "pair":
                        await Pair(Decode<PairIpcRequest>(request), ct);
                        break;
                    case "setOnboardingStep":
                        var step = Decode<SetOnboardingStepRequest>(request).Step;
                        var current = states.ReadOnboardingStep();
                        if (step != current && !(current == StateStore.StepPermissions && step == StateStore.StepDone)) throw new ArgumentException("invalid_onboarding_step");
                        states.SetOnboardingStep(step);
                        break;
                    case "unlockWithGuardianCode":
                        var unlock = Decode<UnlockWithGuardianCodeRequest>(request);
                        ValidatePurpose(unlock.Purpose);
                        protection.DisableWithGuardianCode(unlock.Code, unlock.Minutes, parents);
                        response = new UnlockResponse(unlock.Purpose == "parentArea" ? parents.Issue(identity) : null);
                        break;
                    case "leaveParentArea":
                        parents.Require(identity, Decode<LeaveParentAreaRequest>(request).ParentToken, true);
                        protection.Reactivate("manual");
                        break;
                    case "requestTime":
                        response = timeRequest = await api.RequestTime(new(Decode<RequestTimeRequest>(request).Minutes), ct);
                        break;
                    case "currentTimeRequest": response = timeRequest = await api.CurrentTimeRequest(ct); break;
                    case "useBonus": await sync.UseBonus(ct); break;
                    case "syncNow":
                        parents.Require(identity, Decode<SyncNowRequest>(request).ParentToken);
                        if (Environment.TickCount64 < sync.HeartbeatRetryAt) throw new InvalidOperationException("retry_later");
                        await sync.Heartbeat(ct);
                        await sync.SyncApps(true, ct);
                        break;
                    case "reactivate": protection.Reactivate("manual"); break;
                    default: throw new ArgumentException("unknown_request");
                }
                return Success(request.Id, response);
            }
            finally
            {
                if (!secure.Paired) await ConfigureDns(CancellationToken.None);
                calls.Release();
            }
        }
        catch (ApiException e) { return new(request.Id, false, Error: e.Message); }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException or UnauthorizedAccessException or JsonException) { return new(request.Id, false, Error: e.Message); }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException) { return new(request.Id, false, Error: "network_error"); }
    }

    private static void ValidatePurpose(string purpose) { if (purpose is not ("unblock" or "parentArea")) throw new ArgumentException("invalid_purpose"); }
    private static T Decode<T>(IpcRequest request) => request.Payload.Deserialize<T>(JsonConfig.Options) ?? throw new ArgumentException("invalid_payload");
    private static IpcResponse Success(string id, object? response) => new(id, true, JsonSerializer.SerializeToElement(response, JsonConfig.Options));

    private async Task Pair(PairIpcRequest request, CancellationToken ct)
    {
        if (secure.Paired) throw new InvalidOperationException("already_paired");
        if (string.IsNullOrWhiteSpace(request.Code)) throw new ArgumentException("invalid_code");
        var origin = (request.ApiBaseUrl ?? BuildConfig.ApiBaseUrl).TrimEnd('/');
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri) || !BuildConfig.IsAllowedOrigin(uri) || !string.IsNullOrEmpty(uri.UserInfo) || uri.AbsolutePath != "/" || uri.Query.Length != 0 || uri.Fragment.Length != 0) throw new ArgumentException("invalid_origin");
        secure.Update(s => s with { ApiBaseUrl = origin });
        var result = await api.Pair(new(request.Code.Trim().ToUpperInvariant(), request.Name ?? Environment.MachineName, DeviceInfoProvider.Model, DeviceInfoProvider.OsVersion, DeviceInfoProvider.AppVersion), ct);
        secure.Update(s => s with { Token = result.DeviceToken });
        await ApplyState(result.State, null, null, ct);
        Interlocked.Exchange(ref forceHeartbeat, 1);
        lastAppsAttempt = 0;
        // Inventory is retried by the worker if the first upload fails.
        try { await sync.SyncApps(true, ct); }
        catch (HttpRequestException) { }
        catch (ApiException e) when (!e.IsUnauthorized) { }
    }

    private AgentView Tick(AgentIdentity identity, TickRequest request)
    {
        lock (tickGate)
        {
            protection.ReactivateIfDue();
            try { language = CultureInfo.GetCultureInfo(request.Language).Name; } catch (CultureNotFoundException) { language = "en"; }
            var foreground = WindowsNative.ValidateForeground(identity, request.Foreground);
            var permissions = request.MissingPermissions?.Where(AgentPermissionIds.Contains).ToList();
            var tick = request with { Foreground = foreground, Locked = request.Locked || !WindowsNative.SessionUnlocked(identity.SessionId), MissingPermissions = permissions };
            if (!sessions.TryGetValue(identity.Key, out var previous) || Environment.TickCount64 - previous.At > 5000) Interlocked.Exchange(ref forceHeartbeat, 1);
            else if (!(previous.Tick.MissingPermissions ?? []).SequenceEqual(permissions ?? [])) Interlocked.Exchange(ref forceHeartbeat, 1);
            sessions[identity.Key] = new(identity, tick, Environment.TickCount64);
            if (foreground is not null)
            {
                try { using var p = Process.GetProcessById(foreground.Pid); if (p.MainModule?.FileName is { } path) inventory.Observe(path); }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException or ArgumentException or InvalidOperationException or global::System.ComponentModel.Win32Exception) { }
            }
            var result = enforcement.Tick(identity, tick, secure.Paired);
            if (!result.View.Paired) return result.View;
            if (result.Close is { } close) ScheduleKill(close);
            if (!identity.IsAdmin) CheckNotices(result.View);
            var notes = notifications.ToList();
            notifications.Clear();
            var locate = locations.Values.FirstOrDefault(p => p.Agent is null && p.Deadline > Environment.TickCount64);
            if (locate is not null) locate.Agent = identity.Key;
            return result.View with
            {
                Notifications = notes,
                LocateCommandId = locate?.Command.Id,
                TimeRequest = timeRequest,
                AutoLocationEnabled = !identity.IsAdmin && states.Current?.Config.AutoLocation == true && !automaticLocationBlocked,
                ProtectionIncomplete = result.View.ProtectionIncomplete || dns.Incomplete
            };
        }
    }

    private void CheckNotices(AgentView view)
    {
        if (!view.Protection.Active || view.Allowance is not { } a) return;
        if (a.RemainingSeconds is { } remaining)
        {
            var (fifteen, five) = AllowanceNotices.Crossed(remaining);
            if (fifteen) AddNotice(a.Date, UsageStore.FlagAllowance15, "allowance_warning", 15);
            if (five) AddNotice(a.Date, UsageStore.FlagAllowance5, "allowance_warning", 5);
        }
        var now = TimeRules.Now(view.Timezone);
        if (TimeRules.SecondsUntilWindowEnd(a.Window, TimeOnly.FromDateTime(now.DateTime)) is { } seconds)
        {
            if (seconds is > 0 and <= 900) AddNotice(a.Date, UsageStore.FlagWindow15, "window_warning", 15);
            if (seconds is > 0 and <= 300) AddNotice(a.Date, UsageStore.FlagWindow5, "window_warning", 5);
        }
    }
    private void AddNotice(string date, string flag, string kind, int minutes)
    {
        if (usage.MarkNotified(date, flag)) notifications.Add(new(kind) { Args = new() { ["minutes"] = minutes.ToString(CultureInfo.InvariantCulture) } });
    }

    private void ScheduleKill(KillRequest request)
    {
        var key = $"{request.Identity.Key}:{request.App.Pid}";
        if (kills.ContainsKey(key)) return;
        DateTime started;
        try { using var process = Process.GetProcessById(request.App.Pid); started = process.StartTime.ToUniversalTime(); }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException or global::System.ComponentModel.Win32Exception) { return; }
        kills[key] = DelayKill();
        async Task DelayKill()
        {
            try
            {
                await Task.Delay(3000, lifetime.Token);
                if (secure.Paired && enforcement.StillBlocked(request)) WindowsNative.Kill(request, started);
            }
            catch (OperationCanceledException) { }
            finally { kills.TryRemove(key, out _); }
        }
    }

    private void AcceptLocation(AgentIdentity identity, LocationResultRequest result)
    {
        lock (tickGate)
        {
            if (!secure.Paired || !locations.TryGetValue(result.CommandId, out var pending) || pending.Agent != identity.Key || pending.Deadline <= Environment.TickCount64 || pending.Result is not null) throw new ArgumentException("unknown_location_command");
            pending.Result = result;
        }
    }

    private void AcceptAutomaticLocation(AgentIdentity identity, LocationResultRequest result)
    {
        if (!secure.Paired || identity.IsAdmin) return;
        automaticLocations.Enqueue(result);
    }

    private async Task FlushLocations(CancellationToken ct)
    {
        PendingLocate[] ready;
        lock (tickGate)
        {
            ready = locations.Values.Where(p => p.Result is not null).ToArray();
            foreach (var pending in ready) locations.Remove(pending.Command.Id);
        }
        foreach (var pending in ready)
        {
            var result = pending.Result!;
            var ack = new CommandAckRequest("failed", result.Error ?? "Location unavailable");
            try
            {
                if (result.Error is null && result.Latitude is >= -90 and <= 90 && result.Longitude is >= -180 and <= 180 && result.AccuracyMeters is null or >= 0)
                {
                    var response = await api.SendLocation(new(result.Latitude.Value, result.Longitude.Value, DateTimeOffset.UtcNow.ToString("O"), result.AccuracyMeters, "manual"), ct);
                    // The server compares automatic fixes against its latest position, so the movement baseline follows it.
                    if (!response.Ignored)
                    {
                        queue.SetLastLocationAt(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
                        queue.SetLastAutoLocation(new(queue.LastAutoLocation()?.At ?? 0, result.Latitude.Value, result.Longitude.Value, result.AccuracyMeters ?? 0));
                    }
                    ack = new("ok");
                }
            }
            finally { sync.Complete(pending.Command, ack); }
        }

        while (automaticLocations.TryDequeue(out var result))
        {
            if (states.Current?.Config.AutoLocation != true || automaticLocationBlocked || result.Error is not null || result.Latitude is not { } latitude || latitude is < -90 or > 90 || result.Longitude is not { } longitude || longitude is < -180 or > 180 || result.AccuracyMeters is < 0)
                continue;
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var accuracy = result.AccuracyMeters ?? 0;
            if (!AutoLocationGuard.ShouldSend(now, queue.LastAutoLocation(), latitude, longitude, accuracy)) continue;
            try
            {
                var response = await api.SendLocation(new(latitude, longitude, DateTimeOffset.UtcNow.ToString("O"), accuracy, "auto"), ct);
                // Only an accepted fix becomes the baseline: the server may have ignored it.
                if (response.Ignored && response.Reason is "plan" or "privacy_mode") automaticLocationBlocked = true;
                if (!response.Ignored) queue.SetLastAutoLocation(new(now, latitude, longitude, accuracy));
            }
            catch (ApiException e) when (!e.IsUnauthorized) { }
            catch (HttpRequestException) { }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested) { }
        }
    }

    private void Unlink()
    {
        // DeviceApi invokes this before exposing a 401 to its caller. No stale state reaches the next tick.
        lock (tickGate)
        {
            secure.Clear(); states.Clear(); enforcement.Clear(); queue.Clear(); inventory.Clear(); parents.Clear();
            notifications.Clear(); locations.Clear(); automaticLocations.Clear(); timeRequest = null;
            Interlocked.Exchange(ref networkChanged, 1);
        }
    }

    internal void RecordStopped()
    {
        if (secure.Paired) events.Record(DeviceEvent.ProtectionDisabled, new() { ["method"] = "service_stopped" });
    }
    public async ValueTask DisposeAsync()
    {
        lifetime.Cancel();
        await Task.WhenAll(kills.Values);
        enforcement.Persist();
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            if (secure.Paired) await events.Flush(timeout.Token, true);
        }
        catch (Exception e) when (e is ApiException or HttpRequestException or OperationCanceledException) { }
        finally { await dns.DisposeAsync(); api.Dispose(); lifetime.Dispose(); }
    }
}
