using System.Text.Json;
using System.Windows.Threading;
using Microsoft.Win32;
using Windows.Devices.Geolocation;
using Saidatela.App.Native;
using Saidatela.App.Resources;
using Saidatela.Core;
using Saidatela.Core.Ipc;

namespace Saidatela.App;

internal sealed class AgentRuntime : IDisposable
{
    internal ServiceClient Client { get; } = new();
    internal AgentView View { get; private set; } = new();
    internal bool Connected { get; private set; }
    internal List<string>? MissingPermissions { get; private set; }
    internal event Action? Updated;
    private readonly Dispatcher dispatcher;
    private readonly CancellationTokenSource stopping = new();
    private DispatcherTimer? permissionsTimer;
    private readonly HashSet<string> locating = [];
    private bool locked = Desktop.IsLocked();
    private long lastClose;
    private long lastClosedWindow;
    internal AgentRuntime(Dispatcher dispatcher) { this.dispatcher = dispatcher; SystemEvents.SessionSwitch += SessionSwitch; }
    private void SessionSwitch(object sender, SessionSwitchEventArgs args)
    {
        if (args.Reason is SessionSwitchReason.SessionLock or SessionSwitchReason.SessionLogoff or SessionSwitchReason.RemoteDisconnect or SessionSwitchReason.ConsoleDisconnect) locked = true;
        if (args.Reason is SessionSwitchReason.SessionUnlock or SessionSwitchReason.SessionLogon or SessionSwitchReason.RemoteConnect or SessionSwitchReason.ConsoleConnect) locked = Desktop.IsLocked();
    }
    internal void Start()
    {
        dispatcher.BeginInvoke((Action)(() =>
        {
            MissingPermissions = PermissionChecker.Missing();
            permissionsTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(30) };
            permissionsTimer.Tick += (_, _) => MissingPermissions = PermissionChecker.Missing();
            permissionsTimer.Start();
        }));
        _ = Task.Run(Loop);
    }

    internal void RefreshPermissions()
    {
        if (dispatcher.CheckAccess()) MissingPermissions = PermissionChecker.Missing();
        else dispatcher.BeginInvoke((Action)(() => MissingPermissions = PermissionChecker.Missing()));
    }
    private async Task Loop()
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        try
        {
            do
            {
                try
                {
                    var foreground = locked ? null : Desktop.Foreground();
                    var language = Strings.Current.Culture.Name;
                    var view = await Client.Tick(new(foreground, Desktop.IdleSeconds(), locked, language, MissingPermissions), stopping.Token);
                    if (view.Block is { Close: true } block && foreground is not null && block.AppId == foreground.AppId && (lastClosedWindow != foreground.Hwnd || Environment.TickCount64 - lastClose > 5000))
                    {
                        Desktop.Close(foreground);
                        lastClosedWindow = foreground.Hwnd;
                        lastClose = Environment.TickCount64;
                    }
                    await dispatcher.InvokeAsync(() =>
                    {
                        View = view;
                        Connected = true;
                        Updated?.Invoke();
                        if (view.LocateCommandId is { } id && locating.Add(id)) _ = Locate(id);
                    });
                }
                catch (Exception e) when (e is IOException or OperationCanceledException or JsonException or ServiceError or UnauthorizedAccessException or ObjectDisposedException)
                {
                    if (stopping.IsCancellationRequested) break;
                    await dispatcher.InvokeAsync(() => { Connected = false; Updated?.Invoke(); });
                }
            } while (await timer.WaitForNextTickAsync(stopping.Token));
        }
        catch (OperationCanceledException) when (stopping.IsCancellationRequested) { }
    }
    private async Task Locate(string id)
    {
        LocationResultRequest result;
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stopping.Token);
        timeout.CancelAfter(TimeSpan.FromSeconds(BuildConfig.LocationTimeoutSeconds));
        try
        {
            var access = await Geolocator.RequestAccessAsync().AsTask(timeout.Token);
            if (access != GeolocationAccessStatus.Allowed) result = new(id, Error: Strings.Current.error_location_denied);
            else
            {
                var locator = new Geolocator { DesiredAccuracy = PositionAccuracy.Default };
                var position = await locator.GetGeopositionAsync(TimeSpan.FromMinutes(1), TimeSpan.FromSeconds(BuildConfig.LocationTimeoutSeconds)).AsTask(timeout.Token);
                var point = position.Coordinate.Point.Position;
                result = new(id, point.Latitude, point.Longitude, position.Coordinate.Accuracy);
            }
        }
        catch (Exception) { result = new(id, Error: Strings.Current.error_location_unavailable); }
        try { await Client.Call<object>("locationResult", result, stopping.Token); }
        catch (Exception e) when (e is IOException or OperationCanceledException or ServiceError) { }
        finally { locating.Remove(id); }
    }
    internal async Task Heartbeat()
    {
        try { await Client.Call<object>("heartbeat", new HeartbeatIpcRequest(), stopping.Token); }
        catch (Exception e) when (e is IOException or OperationCanceledException or ServiceError) { }
    }
    public void Dispose()
    {
        SystemEvents.SessionSwitch -= SessionSwitch;
        permissionsTimer?.Stop();
        stopping.Cancel();
        Client.Dispose();
    }
}
