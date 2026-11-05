using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Win32;
using Saidatela.Core.Data.Model;
using Saidatela.Core.Domain;
using Saidatela.Service.Native;

namespace Saidatela.Service.System;

internal sealed class AppInventory(string directory)
{
    private readonly string path = Path.Combine(directory, "seen-apps.json");
    private Dictionary<string, InstalledApp>? seen;
    private readonly object gate = new();
    private Dictionary<string, InstalledApp> ReadSeen()
    {
        try { return PrivateFiles.Read<Dictionary<string, InstalledApp>>(path) ?? []; }
        catch (JsonException) { return []; }
    }
    internal void Observe(string executable)
    {
        lock (gate)
        {
            seen ??= ReadSeen();
            var app = Describe(executable, null);
            if (app is null || seen.GetValueOrDefault(app.AppId) == app) return;
            seen[app.AppId] = app;
            PrivateFiles.Write(path, seen);
        }
    }
    private static InstalledApp? Describe(string executable, string? name)
    {
        var id = Path.GetFileName(executable).ToLowerInvariant();
        if (id == "saidatela.exe" || PolicyInput.DefaultExemptPackages.Contains(id)) return null;
        try
        {
            var version = FileVersionInfo.GetVersionInfo(executable);
            return new(id, name ?? version.FileDescription ?? version.ProductName ?? id, version.FileVersion);
        }
        catch (IOException) { return null; }
    }
    internal List<InstalledApp> Collect()
    {
        Dictionary<string, InstalledApp> apps;
        lock (gate) { seen ??= ReadSeen(); apps = new(seen); }
        var roots = new List<string> { Environment.GetFolderPath(Environment.SpecialFolder.CommonStartMenu) };
        using var profiles = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList");
        foreach (var key in profiles?.GetSubKeyNames() ?? [])
        {
            using var profile = profiles!.OpenSubKey(key);
            if (profile?.GetValue("ProfileImagePath") is string home)
                roots.Add(Path.Combine(Environment.ExpandEnvironmentVariables(home), @"AppData\Roaming\Microsoft\Windows\Start Menu"));
        }
        foreach (var root in roots.Where(Directory.Exists))
        {
            var options = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint };
            foreach (var shortcut in Directory.EnumerateFiles(root, "*.lnk", options))
            {
                try
                {
                    if (ShellLinks.Target(shortcut) is { } target && Describe(target, Path.GetFileNameWithoutExtension(shortcut)) is { } app) apps[app.AppId] = app;
                }
                catch (Exception e) when (e is COMException or IOException or UnauthorizedAccessException) { }
            }
        }
        foreach (var id in PolicyInput.DefaultSettingsPackages.Concat(PolicyInput.DefaultStorePackages))
            apps.TryAdd(id, new(id, id));
        return apps.Values.OrderBy(a => a.Name, StringComparer.OrdinalIgnoreCase).ToList();
    }
    internal static string Signature(List<InstalledApp> apps) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('\n', apps.OrderBy(a => a.AppId).Select(a => $"{a.AppId}@{a.Version}")))));
    internal void Clear() { lock (gate) { seen = []; File.Delete(path); } }
}
