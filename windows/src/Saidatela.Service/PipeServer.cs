using System.Diagnostics;
using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Saidatela.Core.Domain;
using Saidatela.Core.Ipc;
using Saidatela.Service.Native;

namespace Saidatela.Service;

internal sealed class PipeServer(ServiceBrain brain, ILogger logger)
{
    internal async Task Run(CancellationToken ct)
    {
        var clients = new List<Task>();
        using var slots = new SemaphoreSlim(32);
        var security = new PipeSecurity();
        security.SetAccessRuleProtection(true, false);
        security.AddAccessRule(new(new SecurityIdentifier(WellKnownSidType.NetworkSid, null), PipeAccessRights.FullControl, AccessControlType.Deny));
        foreach (var sid in new[] { WellKnownSidType.LocalSystemSid, WellKnownSidType.BuiltinAdministratorsSid })
            security.AddAccessRule(new(new SecurityIdentifier(sid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        security.AddAccessRule(new(new SecurityIdentifier(WellKnownSidType.AuthenticatedUserSid, null), PipeAccessRights.ReadWrite, AccessControlType.Allow));
        try
        {
            while (!ct.IsCancellationRequested)
            {
                await slots.WaitAsync(ct);
                var pipe = NamedPipeServerStreamAcl.Create("com.saidatela.app", PipeDirection.InOut, 32, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 65536, 65536, security);
                try { await pipe.WaitForConnectionAsync(ct); }
                catch { pipe.Dispose(); slots.Release(); throw; }
                clients.RemoveAll(t => t.IsCompleted);
                clients.Add(Serve(pipe));
            }
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { }
        finally { await Task.WhenAll(clients); }

        async Task Serve(NamedPipeServerStream pipe)
        {
            using (pipe)
            using (var framing = new JsonFraming(pipe))
            {
                try
                {
                    while (!ct.IsCancellationRequested && pipe.IsConnected)
                    {
                        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
                        deadline.CancelAfter(TimeSpan.FromSeconds(120));
                        var request = await framing.Read<IpcRequest>(deadline.Token);
                        if (request is null) break;
                        if (request.Id is not { Length: > 0 and <= 128 } || request.Type is not { Length: > 0 and <= 64 }) throw new JsonException("Invalid envelope");
                        if (!WindowsNative.GetNamedPipeClientProcessId(pipe.SafePipeHandle, out var pid)) throw new UnauthorizedAccessException();
                        using var process = Process.GetProcessById(checked((int)pid));
                        var identity = WindowsNative.Identity(process);
                        string? impersonated = null;
                        pipe.RunAsClient(() => { using var user = WindowsIdentity.GetCurrent(); impersonated = user.User?.Value; });
                        if (identity.SessionId == 0 || identity.UserSid != impersonated) throw new UnauthorizedAccessException();
#if !DEBUG
                        if (!WindowsNative.IsInstalledAgent(process)) throw new UnauthorizedAccessException();
#endif
                        var response = await brain.Dispatch(identity, request, deadline.Token);
                        await framing.Write(response, deadline.Token);
                    }
                }
                catch (Exception e) when (e is IOException or OperationCanceledException or JsonException or UnauthorizedAccessException or ArgumentException or InvalidOperationException or global::System.ComponentModel.Win32Exception)
                { logger.LogDebug("Agent pipe disconnected ({Error})", e.GetType().Name); }
                finally { slots.Release(); }
            }
        }
    }
}
