using System.Security.Principal;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Hosting.WindowsServices;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Saidatela.Service;

internal static class Program
{
    private static async Task Main(string[] args)
    {
        using var identity = WindowsIdentity.GetCurrent();
        if (!identity.IsSystem) throw new InvalidOperationException("Saidatela.Service must run as LocalSystem");
        var builder = Host.CreateApplicationBuilder(args);
        builder.Services.AddWindowsService(o => o.ServiceName = "Saidatela");
        builder.Services.Configure<HostOptions>(o => o.ShutdownTimeout = TimeSpan.FromSeconds(60));
        builder.Services.AddSingleton<ShutdownState>();
        if (WindowsServiceHelpers.IsWindowsService()) builder.Services.AddSingleton<IHostLifetime, ShutdownLifetime>();
        builder.Services.AddHostedService<MonitorService>();
        await builder.Build().RunAsync();
    }
}

internal sealed class ShutdownState { internal volatile bool SystemShutdown; }

internal sealed class ShutdownLifetime : WindowsServiceLifetime
{
    private readonly ShutdownState state;
    public ShutdownLifetime(IHostEnvironment environment, IHostApplicationLifetime lifetime, ILoggerFactory logger,
        IOptions<HostOptions> options, IOptions<WindowsServiceLifetimeOptions> serviceOptions, ShutdownState state)
        : base(environment, lifetime, logger, options, serviceOptions) { this.state = state; CanShutdown = true; }
    protected override void OnShutdown() { state.SystemShutdown = true; base.OnShutdown(); }
}
