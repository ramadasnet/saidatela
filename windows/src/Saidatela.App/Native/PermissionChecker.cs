using Microsoft.Win32;
using Windows.Devices.Geolocation;

namespace Saidatela.App.Native;

internal static class PermissionChecker
{
    internal static List<string> Missing()
    {
        var missing = new List<string>();
        if (!LocationAvailable()) missing.Add("location");
        if (!NotificationsEnabled()) missing.Add("notifications");
        return missing;
    }

    internal static bool LocationAvailable()
    {
        try { return new Geolocator().LocationStatus is not (PositionStatus.Disabled or PositionStatus.NotAvailable); }
        catch (Exception e) when (e is global::System.Runtime.InteropServices.COMException or UnauthorizedAccessException or InvalidOperationException) { return false; }
    }

    internal static bool NotificationsEnabled()
    {
        try
        {
            using var balloons = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced");
            if (balloons?.GetValue("EnableBalloonTips") is 0) return false;
            using var toasts = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\PushNotifications");
            if (toasts?.GetValue("ToastEnabled") is 0) return false;
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or global::System.Security.SecurityException) { return false; }
    }
}
