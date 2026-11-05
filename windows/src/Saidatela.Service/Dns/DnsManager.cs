using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using Microsoft.Extensions.Logging;
using Microsoft.Win32;
using Saidatela.Core;
using Saidatela.Core.Data.Model;
using Saidatela.Core.Dns;
using Saidatela.Service.System;

namespace Saidatela.Service.Dns;

internal record AdapterDns(string Id, List<string> Ipv4, List<string> Ipv6);

/// <summary>Loopback UDP forwarder and write-ahead adapter DNS recovery journal.</summary>
internal sealed class DnsManager(string directory, ILogger logger) : IAsyncDisposable
{
    private readonly string journal = Path.Combine(directory, "dns-backup.json");
    private readonly SemaphoreSlim gate = new(1);
    private readonly SemaphoreSlim requests = new(64);
    private CancellationTokenSource? stopping;
    private UdpClient? ipv4, ipv6;
    private HttpClient? http;
    private Task[] listeners = [];
    private string? code;
    internal bool Incomplete { get; private set; }

    internal async Task Configure(NextDnsConfig? config, CancellationToken ct)
    {
        await gate.WaitAsync(ct);
        try
        {
            var next = config is { Enabled: true } ? config.Code?.Trim() : null;
            if (string.IsNullOrEmpty(next)) { Incomplete = false; await Stop(); return; }
            if (next != code)
            {
                await Stop();
                var endpoint = new Uri(DohClient.EndpointFor(BuildConfig.DohBaseUrl, next));
                if (!BuildConfig.IsAllowedOrigin(endpoint)) throw new InvalidOperationException("Invalid DoH origin");
                ipv4 = new UdpClient(AddressFamily.InterNetwork);
                ipv4.ExclusiveAddressUse = true;
                ipv4.Client.Bind(new IPEndPoint(IPAddress.Loopback, 53));
                ipv6 = new UdpClient(AddressFamily.InterNetworkV6);
                ipv6.Client.DualMode = false;
                ipv6.ExclusiveAddressUse = true;
                ipv6.Client.Bind(new IPEndPoint(IPAddress.IPv6Loopback, 53));
                var handler = new SocketsHttpHandler { UseProxy = false, ConnectCallback = ConnectNextDns };
                http = new(handler) { Timeout = TimeSpan.FromSeconds(10) };
                var doh = new DohClient(http, endpoint.AbsoluteUri);
                stopping = new();
                listeners = [Listen(ipv4, doh, stopping.Token), Listen(ipv6, doh, stopping.Token)];
                code = next;
            }
            await ApplyAdapters(ct);
            Incomplete = false;
        }
        catch
        {
            Incomplete = true;
            await Stop();
            throw;
        }
        finally { gate.Release(); }
    }

    private static async ValueTask<Stream> ConnectNextDns(SocketsHttpConnectionContext context, CancellationToken ct)
    {
        Exception? last = null;
        foreach (var ip in new[] { "45.90.28.0", "45.90.30.0" })
        {
            var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
            try
            {
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromSeconds(4));
                await socket.ConnectAsync(IPAddress.Parse(ip), context.DnsEndPoint.Port, timeout.Token);
                return new NetworkStream(socket, ownsSocket: true);
            }
            catch (Exception e) when (e is SocketException or OperationCanceledException) { socket.Dispose(); last = e; ct.ThrowIfCancellationRequested(); }
        }
        throw new IOException("NextDNS bootstrap connection failed", last);
    }

    private async Task Listen(UdpClient udp, DohClient doh, CancellationToken ct)
    {
        var inflight = new List<Task>();
        try
        {
            while (!ct.IsCancellationRequested)
            {
                var query = await udp.ReceiveAsync(ct);
                if (!requests.Wait(0)) continue;
                inflight.RemoveAll(t => t.IsCompleted);
                inflight.Add(Forward(query));
            }
        }
        catch (Exception e) when (e is OperationCanceledException or ObjectDisposedException or SocketException) { }
        finally { await Task.WhenAll(inflight); }

        async Task Forward(UdpReceiveResult query)
        {
            try
            {
                if (DnsPacket.Parse(query.Buffer) is not { } packet) return;
                byte[] answer;
                try
                {
                    answer = await doh.Resolve(query.Buffer, ct);
                    if (DnsPacket.ReadShort(answer, 0) != packet.TransactionId || (answer[2] & 0x80) == 0) throw new IOException("Invalid DNS response");
                }
                catch (Exception e) when (e is HttpRequestException or IOException or OperationCanceledException) { answer = packet.BuildServFail(); }
                await udp.SendAsync(answer, query.RemoteEndPoint, ct);
            }
            catch (Exception e) when (e is SocketException or ObjectDisposedException or OperationCanceledException) { }
            finally { requests.Release(); }
        }
    }

    private static List<string> StaticServers(string id, bool v6)
    {
        using var key = Registry.LocalMachine.OpenSubKey($@"SYSTEM\CurrentControlSet\Services\{(v6 ? "Tcpip6" : "Tcpip")}\Parameters\Interfaces\{id}");
        var value = key?.GetValue("NameServer");
        return (value is string[] list ? list : (value as string ?? "").Split([',', ' ', ';'], StringSplitOptions.RemoveEmptyEntries))
            .Where(s => IPAddress.TryParse(s, out _)).ToList();
    }

    private async Task ApplyAdapters(CancellationToken ct)
    {
        var saved = PrivateFiles.Read<List<AdapterDns>>(journal) ?? [];
        foreach (var adapter in NetworkInterface.GetAllNetworkInterfaces().Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType is not (NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel)))
        {
            var properties = adapter.GetIPProperties();
            if (!saved.Any(s => s.Id.Equals(adapter.Id, StringComparison.OrdinalIgnoreCase)))
            {
                saved.Add(new(adapter.Id, StaticServers(adapter.Id, false), StaticServers(adapter.Id, true)));
                PrivateFiles.Write(journal, saved);
            }
            if (adapter.Supports(NetworkInterfaceComponent.IPv4) && !properties.DnsAddresses.Where(a => a.AddressFamily == AddressFamily.InterNetwork).SequenceEqual(new[] { IPAddress.Loopback })) await Set(properties.GetIPv4Properties().Index, false, ["127.0.0.1"], ct);
            if (adapter.Supports(NetworkInterfaceComponent.IPv6) && !properties.DnsAddresses.Where(a => a.AddressFamily == AddressFamily.InterNetworkV6).SequenceEqual(new[] { IPAddress.IPv6Loopback })) await Set(properties.GetIPv6Properties().Index, true, ["::1"], ct);
        }
    }

    internal async Task Restore(CancellationToken ct)
    {
        var saved = PrivateFiles.Read<List<AdapterDns>>(journal) ?? [];
        foreach (var entry in saved.ToArray())
        {
            var adapter = NetworkInterface.GetAllNetworkInterfaces().FirstOrDefault(n => n.Id.Equals(entry.Id, StringComparison.OrdinalIgnoreCase));
            if (adapter is null) continue;
            try
            {
                var properties = adapter.GetIPProperties();
                if (adapter.Supports(NetworkInterfaceComponent.IPv4)) await Set(properties.GetIPv4Properties().Index, false, entry.Ipv4, ct);
                if (adapter.Supports(NetworkInterfaceComponent.IPv6)) await Set(properties.GetIPv6Properties().Index, true, entry.Ipv6, ct);
                saved.Remove(entry);
                PrivateFiles.Write(journal, saved);
            }
            catch (Exception e) when (e is IOException or InvalidOperationException or NetworkInformationException or OperationCanceledException)
            { Incomplete = true; logger.LogError(e, "Could not restore adapter DNS; recovery journal retained"); ct.ThrowIfCancellationRequested(); }
        }
        if (saved.Count == 0) File.Delete(journal);
    }

    private static async Task Set(int index, bool v6, List<string> addresses, CancellationToken ct)
    {
        var prefix = new[] { "interface", v6 ? "ipv6" : "ipv4" };
        await Netsh(prefix.Concat(new[] { "set", "dnsservers", $"name={index}", addresses.Count == 0 ? "source=dhcp" : "source=static" }).Concat(addresses.Count == 0 ? [] : new[] { $"address={addresses[0]}", "validate=no" }), ct);
        for (var i = 1; i < addresses.Count; i++)
            await Netsh(prefix.Concat(new[] { "add", "dnsservers", $"name={index}", $"address={addresses[i]}", $"index={i + 1}", "validate=no" }), ct);
    }

    private static async Task Netsh(IEnumerable<string> arguments, CancellationToken ct)
    {
        var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "netsh.exe")) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        foreach (var arg in arguments) start.ArgumentList.Add(arg);
        using var process = Process.Start(start) ?? throw new IOException("Could not start netsh");
        var output = process.StandardOutput.ReadToEndAsync(ct);
        var error = process.StandardError.ReadToEndAsync(ct);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(15));
        try { await process.WaitForExitAsync(timeout.Token); }
        catch { if (!process.HasExited) process.Kill(); throw; }
        await Task.WhenAll(output, error);
        if (process.ExitCode != 0) throw new IOException($"netsh failed ({process.ExitCode}): {await output} {await error}");
    }

    private async Task Stop()
    {
        // Restore before closing listeners so a successful restore never leaves an outage window.
        try { await Restore(CancellationToken.None); }
        finally
        {
            stopping?.Cancel();
            ipv4?.Dispose(); ipv6?.Dispose();
            await Task.WhenAll(listeners);
            http?.Dispose(); stopping?.Dispose();
            stopping = null; ipv4 = null; ipv6 = null; http = null; listeners = []; code = null;
        }
    }
    public async ValueTask DisposeAsync() { await gate.WaitAsync(); try { await Stop(); } finally { gate.Release(); } }
}
