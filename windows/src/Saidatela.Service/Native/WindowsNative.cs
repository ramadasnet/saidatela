using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32.SafeHandles;
using Saidatela.Core.Domain;
using Saidatela.Core.Ipc;

namespace Saidatela.Service.Native;

internal static class WindowsNative
{
    [DllImport("kernel32.dll", SetLastError = true)] internal static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe, out uint pid);
    [DllImport("advapi32.dll", SetLastError = true)] private static extern bool OpenProcessToken(IntPtr process, uint access, out SafeAccessTokenHandle token);
    [DllImport("advapi32.dll", SetLastError = true)] private static extern bool GetTokenInformation(SafeAccessTokenHandle token, int kind, IntPtr info, int length, out int needed);
    [DllImport("wtsapi32.dll", SetLastError = true)] private static extern bool WTSQueryUserToken(uint session, out SafeAccessTokenHandle token);
    [DllImport("wtsapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool WTSEnumerateSessions(IntPtr server, int reserved, int version, out IntPtr sessions, out int count);
    [DllImport("wtsapi32.dll")] private static extern void WTSFreeMemory(IntPtr memory);
    [DllImport("wtsapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool WTSQuerySessionInformation(IntPtr server, int session, int kind, out IntPtr memory, out int size);
    [DllImport("userenv.dll", SetLastError = true)] private static extern bool CreateEnvironmentBlock(out IntPtr environment, SafeAccessTokenHandle token, bool inherit);
    [DllImport("userenv.dll")] private static extern bool DestroyEnvironmentBlock(IntPtr environment);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool CreateProcessAsUser(SafeAccessTokenHandle token, string application, StringBuilder command, IntPtr processAttributes, IntPtr threadAttributes, bool inheritHandles, uint flags, IntPtr environment, string directory, ref StartupInfo startup, out ProcessInformation process);
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    private delegate bool EnumWindow(IntPtr window, IntPtr parameter);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr parent, EnumWindow callback, IntPtr parameter);
    [DllImport("kernel32.dll")] internal static extern bool GetSystemPowerStatus(out PowerStatus status);

    [StructLayout(LayoutKind.Sequential)] private struct SidAndAttributes { public IntPtr Sid; public uint Attributes; }
    [StructLayout(LayoutKind.Sequential)] private struct TokenGroups { public uint Count; public SidAndAttributes First; }
    [StructLayout(LayoutKind.Sequential)] private struct WtsSession { public int Id; public IntPtr Station; public int State; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct StartupInfo
    {
        public int Size; public string? Reserved; public string? Desktop; public string? Title;
        public int X, Y, Width, Height, XChars, YChars, Fill, Flags; public short Show, ReservedSize;
        public IntPtr Reserved2, Input, Output, Error;
    }
    [StructLayout(LayoutKind.Sequential)] private struct ProcessInformation { public IntPtr Process, Thread; public uint Pid, Tid; }
    [StructLayout(LayoutKind.Sequential)] internal struct PowerStatus { public byte Ac, Flags, Percent, Reserved; public uint Life, FullLife; }

    internal static AgentIdentity Identity(Process process)
    {
        if (!OpenProcessToken(process.Handle, 8, out var token)) throw new Win32Exception();
        using (token) return Identity(token, process.SessionId);
    }

    private static AgentIdentity Identity(SafeAccessTokenHandle token, int session)
    {
        using var user = new WindowsIdentity(token.DangerousGetHandle());
        GetTokenInformation(token, 2, IntPtr.Zero, 0, out var size);
        if (size <= 0) throw new Win32Exception();
        var memory = Marshal.AllocHGlobal(size);
        try
        {
            if (!GetTokenInformation(token, 2, memory, size, out _)) throw new Win32Exception();
            var count = Marshal.ReadInt32(memory);
            var offset = Marshal.OffsetOf<TokenGroups>(nameof(TokenGroups.First)).ToInt32();
            var admin = false;
            for (var i = 0; i < count; i++)
            {
                var group = Marshal.PtrToStructure<SidAndAttributes>(memory + offset + i * Marshal.SizeOf<SidAndAttributes>());
                // Membership, not enabled-state: SE_GROUP_USE_FOR_DENY_ONLY also identifies an administrator.
                if (new SecurityIdentifier(group.Sid).IsWellKnown(WellKnownSidType.BuiltinAdministratorsSid)) admin = true;
            }
            return new(user.User?.Value ?? throw new UnauthorizedAccessException(), session, admin);
        }
        finally { Marshal.FreeHGlobal(memory); }
    }

    internal static List<AgentIdentity> ActiveSessions()
    {
        if (!WTSEnumerateSessions(IntPtr.Zero, 0, 1, out var memory, out var count)) throw new Win32Exception();
        var result = new List<AgentIdentity>();
        try
        {
            for (var i = 0; i < count; i++)
            {
                var session = Marshal.PtrToStructure<WtsSession>(memory + i * Marshal.SizeOf<WtsSession>());
                if (session.State != 0 || session.Id == 0 || !WTSQueryUserToken((uint)session.Id, out var token)) continue;
                using (token) result.Add(Identity(token, session.Id));
            }
            return result;
        }
        finally { WTSFreeMemory(memory); }
    }

    internal static bool SessionUnlocked(int session)
    {
        if (!WTSQuerySessionInformation(IntPtr.Zero, session, 25, out var data, out var size)) return false;
        try { return size >= 20 && Marshal.ReadInt32(data) == 1 && Marshal.ReadInt32(data, 16) == 1; }
        finally { WTSFreeMemory(data); }
    }

    internal static void LaunchAgent(int session)
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Saidatela.exe");
        if (!File.Exists(path)) return;
        if (!WTSQueryUserToken((uint)session, out var token)) throw new Win32Exception();
        using (token)
        {
            if (!CreateEnvironmentBlock(out var environment, token, false)) throw new Win32Exception();
            try
            {
                var startup = new StartupInfo { Size = Marshal.SizeOf<StartupInfo>(), Desktop = @"winsta0\default" };
                if (!CreateProcessAsUser(token, path, new StringBuilder($"\"{path}\" --background"), IntPtr.Zero, IntPtr.Zero, false, 0x400, environment, AppContext.BaseDirectory, ref startup, out var process)) throw new Win32Exception();
                CloseHandle(process.Process);
                CloseHandle(process.Thread);
            }
            finally { DestroyEnvironmentBlock(environment); }
        }
    }

    internal static ForegroundApp? ValidateForeground(AgentIdentity caller, ForegroundApp? claimed)
    {
        if (claimed is null) return null;
        try
        {
            using var process = Process.GetProcessById(claimed.Pid);
            if (Identity(process).Key != caller.Key) return null;
            GetWindowThreadProcessId((IntPtr)claimed.Hwnd, out var windowPid);
            // Window handles belong to the interactive session and do not resolve from this service's session (the
            // lookup returns 0). The process owner and session were already checked, so only a resolved window that
            // disagrees with the claim is rejected.
            if (windowPid != 0 && windowPid != claimed.Pid)
            {
                using var host = Process.GetProcessById(checked((int)windowPid));
                if (host.SessionId != caller.SessionId || !host.ProcessName.Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase)) return null;
                var found = false;
                EnumChildWindows((IntPtr)claimed.Hwnd, (window, _) =>
                {
                    GetWindowThreadProcessId(window, out var childPid);
                    if (childPid == claimed.Pid) found = true;
                    return !found;
                }, IntPtr.Zero);
                if (!found) return null;
            }
            var path = process.MainModule?.FileName;
            if (path is null) return null;
            var app = Path.GetFileName(path).ToLowerInvariant();
            // Exempt names only count when the binary sits in its real location; a copy renamed by the child must not
            // inherit the exemption, so it gets a distinct app id and is enforced like any other app.
            var id = IsSpoofedExemptName(app, path) ? $"unverified-{app}" : app;
            var name = app;
            try
            {
                var info = FileVersionInfo.GetVersionInfo(path);
                name = info.FileDescription ?? info.ProductName ?? app;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            return new(id, name, claimed.Pid, claimed.Hwnd);
        }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException or Win32Exception) { return null; }
    }

    private static bool IsSpoofedExemptName(string app, string path)
    {
        var own = app is "saidatela.exe" or "saidatela.service.exe";
        if (!own && !PolicyInput.DefaultExemptPackages.Contains(app)) return false;
        var directory = Path.GetFullPath(own ? AppContext.BaseDirectory : Environment.GetFolderPath(Environment.SpecialFolder.Windows));
        var separator = Path.DirectorySeparatorChar.ToString();
        if (!directory.EndsWith(separator)) directory += separator;
        return !Path.GetFullPath(path).StartsWith(directory, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>True when the pipe client runs the installed agent binary, not a copy or another program run by the child.</summary>
    internal static bool IsInstalledAgent(Process process)
    {
        try
        {
            var path = process.MainModule?.FileName;
            return path is not null && string.Equals(Path.GetFullPath(path), Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "Saidatela.exe")), StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception e) when (e is InvalidOperationException or Win32Exception or NotSupportedException) { return false; }
    }

    internal static void Kill(KillRequest request, DateTime processStarted)
    {
        try
        {
            using var original = Process.GetProcessById(request.App.Pid);
            if (original.StartTime.ToUniversalTime() != processStarted) return;
            // Full path, not file name: a renamed copy must not take the real explorer.exe or agent down with it.
            var target = original.MainModule?.FileName is { } file ? Path.GetFullPath(file) : null;
            if (target is null) return;
            foreach (var process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(target)))
            {
                using (process)
                {
                    try
                    {
                        var identity = Identity(process);
                        if (!identity.IsAdmin && identity.Key == request.Identity.Key && process.MainModule?.FileName is { } path && string.Equals(Path.GetFullPath(path), target, StringComparison.OrdinalIgnoreCase))
                            process.Kill();
                    }
                    catch (Exception e) when (e is ArgumentException or InvalidOperationException or Win32Exception) { }
                }
            }
        }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException or Win32Exception) { }
    }
}
