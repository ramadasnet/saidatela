using System.Net.NetworkInformation;
using Saidatela.Core.Data.Model;
using Saidatela.Service.Native;

namespace Saidatela.Service.System;

internal record NetworkSnapshot(NetworkInfo Network, VpnInfo Vpn);

internal sealed class NetworkMonitor : IDisposable
{
    internal event Action? Changed;
    internal NetworkMonitor()
    {
        NetworkChange.NetworkAddressChanged += AddressChanged;
        NetworkChange.NetworkAvailabilityChanged += AvailabilityChanged;
    }
    private void AddressChanged(object? sender, EventArgs args) => Changed?.Invoke();
    private void AvailabilityChanged(object? sender, NetworkAvailabilityEventArgs args) => Changed?.Invoke();
    internal static NetworkSnapshot Snapshot()
    {
        var up = NetworkInterface.GetAllNetworkInterfaces().Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback).ToArray();
        var wifi = up.Any(n => n.NetworkInterfaceType == NetworkInterfaceType.Wireless80211);
        var vpn = up.FirstOrDefault(n => n.NetworkInterfaceType is NetworkInterfaceType.Tunnel or NetworkInterfaceType.Ppp || new[] { "vpn", "wireguard", "tap", "tun", "openvpn" }.Any(s => n.Description.Contains(s, StringComparison.OrdinalIgnoreCase)));
        return new(new(wifi ? "wifi" : up.Length > 0 ? "ethernet" : "none", wifi ? Wlan.Ssid() : null), new(vpn is not null, vpn?.Name));
    }
    internal static string Signature(NetworkSnapshot snapshot) => $"{snapshot}|" + string.Join('|', NetworkInterface.GetAllNetworkInterfaces()
        .OrderBy(n => n.Id).Select(n => $"{n.Id}:{n.OperationalStatus}:{string.Join(',', n.GetIPProperties().UnicastAddresses.Select(a => a.Address))}"));
    public void Dispose()
    {
        NetworkChange.NetworkAddressChanged -= AddressChanged;
        NetworkChange.NetworkAvailabilityChanged -= AvailabilityChanged;
    }
}
