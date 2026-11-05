using Microsoft.Win32;
using Saidatela.Service.Native;

namespace Saidatela.Service.System;

internal static class DeviceInfoProvider
{
    internal static string AppVersion => typeof(DeviceInfoProvider).Assembly.GetName().Version?.ToString(3) ?? "1.0.0";
    internal static string Model
    {
        get
        {
            using var bios = Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\BIOS");
            return $"{bios?.GetValue("SystemManufacturer")} {bios?.GetValue("SystemProductName")}".Trim();
        }
    }
    internal static string OsVersion => $"{(Environment.OSVersion.Version.Build >= 22000 ? "11" : "10")} ({Environment.OSVersion.Version.Build})";
    internal static int? BatteryLevel() => WindowsNative.GetSystemPowerStatus(out var s) && (s.Flags & 128) == 0 && s.Percent <= 100 ? s.Percent : null;
}
