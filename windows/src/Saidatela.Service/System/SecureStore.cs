using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using Saidatela.Core;
using Saidatela.Core.Data.Api;

namespace Saidatela.Service.System;

internal record Credentials(string? Token = null, string? PinHash = null, string? PinSalt = null, string? ApiBaseUrl = null);

/// <summary>Private ProgramData files; DPAPI additionally binds credentials to this machine.</summary>
internal sealed class SecureStore
{
    internal string DirectoryPath { get; }
    private readonly string path;
    private Credentials value;
    private readonly object gate = new();
    internal SecureStore()
    {
        DirectoryPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Saidatela");
        var directory = new DirectoryInfo(DirectoryPath);
        if (directory.Exists && directory.Attributes.HasFlag(FileAttributes.ReparsePoint)) throw new IOException("Data directory cannot be a reparse point");
        if (directory.Exists && directory.GetAccessControl().GetOwner(typeof(SecurityIdentifier)) is SecurityIdentifier owner &&
            !owner.IsWellKnown(WellKnownSidType.LocalSystemSid) && !owner.IsWellKnown(WellKnownSidType.BuiltinAdministratorsSid))
            throw new IOException("Data directory must be owned by SYSTEM or Administrators");
        var acl = new DirectorySecurity();
        acl.SetAccessRuleProtection(true, false);
        foreach (var sid in new[] { WellKnownSidType.LocalSystemSid, WellKnownSidType.BuiltinAdministratorsSid })
            acl.AddAccessRule(new(new SecurityIdentifier(sid, null), FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
        acl.SetOwner(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null));
        if (!directory.Exists) directory.Create(acl); else directory.SetAccessControl(acl);
        foreach (var entry in directory.EnumerateFileSystemInfos())
        {
            if (entry.Attributes.HasFlag(FileAttributes.ReparsePoint) || entry is DirectoryInfo) throw new IOException("Unexpected data directory entry");
            var fileAcl = new FileSecurity();
            fileAcl.SetAccessRuleProtection(false, false);
            ((FileInfo)entry).SetAccessControl(fileAcl);
        }
        path = Path.Combine(DirectoryPath, "credentials.dat");
        value = File.Exists(path) ? JsonSerializer.Deserialize<Credentials>(ProtectedData.Unprotect(File.ReadAllBytes(path), null, DataProtectionScope.LocalMachine), JsonConfig.Options) ?? new() : new();
    }
    internal bool Paired { get { lock (gate) return value.Token is not null; } }
    internal Credentials Read() { lock (gate) return value; }
    internal void Update(Func<Credentials, Credentials> change)
    {
        lock (gate)
        {
            var updated = change(value);
            var bytes = ProtectedData.Protect(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(updated, JsonConfig.Options)), null, DataProtectionScope.LocalMachine);
            var temporary = path + ".tmp";
            using (var file = new FileStream(temporary, FileMode.Create, FileAccess.Write, FileShare.None)) { file.Write(bytes); file.Flush(true); }
            File.Move(temporary, path, true);
            value = updated;
        }
    }
    internal string BaseUrl => Read().ApiBaseUrl ?? BuildConfig.ApiBaseUrl;
    internal void Clear() { Update(_ => new()); }
}
