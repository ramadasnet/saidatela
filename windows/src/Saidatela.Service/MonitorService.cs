using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Win32;
using Saidatela.Service.System;

namespace Saidatela.Service;

internal sealed class MonitorService(ILogger<MonitorService> logger, ShutdownState shutdown) : BackgroundService
{
    private ServiceBrain? brain;
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var secure = new SecureStore();
        await using var runtime = new ServiceBrain(secure, logger);
        brain = runtime;
        using var key = Registry.LocalMachine.CreateSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Run");
        key.SetValue("Saidatela", $"\"{Path.Combine(AppContext.BaseDirectory, "Saidatela.exe")}\" --background");
        using var network = new NetworkMonitor();
        network.Changed += runtime.NetworkChanged;
        await runtime.Start(stoppingToken);
        var pipe = new PipeServer(runtime, logger);
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        var work = runtime.Run(linked.Token);
        var ipc = pipe.Run(linked.Token);
        await Task.WhenAny(work, ipc);
        await linked.CancelAsync();
        await Task.WhenAll(work, ipc);
    }

    public override async Task StopAsync(CancellationToken cancellationToken)
    {
        // Queue before stopping the worker; it persists even when best-effort delivery fails.
        if (!shutdown.SystemShutdown) brain?.RecordStopped();
        await base.StopAsync(cancellationToken);
    }
}
