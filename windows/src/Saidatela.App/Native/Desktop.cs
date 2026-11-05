using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Saidatela.Core.Ipc;

namespace Saidatela.App.Native;

internal static class Desktop
{
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    private delegate bool EnumWindow(IntPtr window, IntPtr parameter);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr parent, EnumWindow callback, IntPtr parameter);
    [DllImport("user32.dll")] private static extern bool GetLastInputInfo(ref LastInput info);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool PostMessage(IntPtr window, uint message, IntPtr wparam, IntPtr lparam);
    [DllImport("user32.dll")] internal static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] internal static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
    [DllImport("wtsapi32.dll", CharSet = CharSet.Unicode)] private static extern bool WTSQuerySessionInformation(IntPtr server, int session, int kind, out IntPtr data, out int size);
    [DllImport("wtsapi32.dll")] private static extern void WTSFreeMemory(IntPtr data);
    [StructLayout(LayoutKind.Sequential)] private struct LastInput { public uint Size, Time; }

    internal static double IdleSeconds()
    {
        var info = new LastInput { Size = (uint)Marshal.SizeOf<LastInput>() };
        return GetLastInputInfo(ref info) ? unchecked((uint)Environment.TickCount - info.Time) / 1000.0 : double.MaxValue;
    }
    internal static bool IsLocked()
    {
        using var process = Process.GetCurrentProcess();
        if (!WTSQuerySessionInformation(IntPtr.Zero, process.SessionId, 25, out var data, out var size)) return true;
        try { return size < 20 || Marshal.ReadInt32(data) != 1 || Marshal.ReadInt32(data, 16) != 1; }
        finally { WTSFreeMemory(data); }
    }
    internal static ForegroundApp? Foreground()
    {
        var window = GetForegroundWindow();
        if (window == IntPtr.Zero) return null;
        GetWindowThreadProcessId(window, out var pid);
        try
        {
            using var host = Process.GetProcessById(checked((int)pid));
            if (host.ProcessName.Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase))
            {
                var hostPid = pid;
                EnumChildWindows(window, (child, _) =>
                {
                    GetWindowThreadProcessId(child, out var childPid);
                    if (childPid != hostPid && childPid != 0)
                    {
                        try
                        {
                            using var process = Process.GetProcessById(checked((int)childPid));
                            if (process.SessionId == host.SessionId && process.MainModule?.FileName is not null) { pid = childPid; return false; }
                        }
                        catch (Exception e) when (e is Win32Exception or InvalidOperationException or ArgumentException) { }
                    }
                    return true;
                }, IntPtr.Zero);
            }
            using var app = Process.GetProcessById(checked((int)pid));
            var path = app.MainModule?.FileName;
            if (path is null) return null;
            var id = Path.GetFileName(path).ToLowerInvariant();
            var name = id;
            try { var version = FileVersionInfo.GetVersionInfo(path); name = version.FileDescription ?? version.ProductName ?? id; }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            return new(id, name, checked((int)pid), window.ToInt64());
        }
        catch (Exception e) when (e is Win32Exception or InvalidOperationException or ArgumentException) { return null; }
    }
    internal static void Close(ForegroundApp app)
    {
        var window = (IntPtr)app.Hwnd;
        if (window == GetForegroundWindow()) PostMessage(window, 0x10, IntPtr.Zero, IntPtr.Zero);
    }
    internal static void DarkTitleBar(IntPtr window, bool dark)
    {
        var value = dark ? 1 : 0;
        if (DwmSetWindowAttribute(window, 20, ref value, sizeof(int)) != 0) DwmSetWindowAttribute(window, 19, ref value, sizeof(int));
    }
}
