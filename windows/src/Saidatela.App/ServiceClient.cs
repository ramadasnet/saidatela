using System.IO.Pipes;
using System.Security.Principal;
using System.Text.Json;
using Saidatela.Core.Data.Api;
using Saidatela.Core.Ipc;

namespace Saidatela.App;

internal sealed class ServiceError(string message) : Exception(message);

/// <summary>Ticks have their own persistent connection, independent of slow guardian/API operations.</summary>
internal sealed class ServiceClient : IDisposable
{
    private NamedPipeClientStream? tickPipe;
    private JsonFraming? tickFrames;
    internal async Task<AgentView> Tick(TickRequest request, CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(3));
        try
        {
            if (tickPipe is null)
            {
                tickPipe = NewPipe();
                await tickPipe.ConnectAsync(timeout.Token);
                tickFrames = new(tickPipe);
            }
            return await Exchange<AgentView>(tickFrames!, "tick", request, timeout.Token) ?? throw new IOException("Missing tick response");
        }
        catch { ResetTick(); throw; }
    }
    internal async Task<T?> Call<T>(string type, object payload, CancellationToken ct = default)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(110));
        using var pipe = NewPipe();
        using (var connect = CancellationTokenSource.CreateLinkedTokenSource(timeout.Token))
        {
            connect.CancelAfter(TimeSpan.FromSeconds(2));
            await pipe.ConnectAsync(connect.Token);
        }
        using var frames = new JsonFraming(pipe);
        return await Exchange<T>(frames, type, payload, timeout.Token);
    }
    private static NamedPipeClientStream NewPipe() => new(".", "com.saidatela.app", PipeDirection.InOut, PipeOptions.Asynchronous, TokenImpersonationLevel.Identification);
    private static async Task<T?> Exchange<T>(JsonFraming frames, string type, object payload, CancellationToken ct)
    {
        var id = Guid.NewGuid().ToString("N");
        await frames.Write(new IpcRequest(id, type, JsonSerializer.SerializeToElement(payload, JsonConfig.Options)), ct);
        var response = await frames.Read<IpcResponse>(ct) ?? throw new IOException("Service disconnected");
        if (response.Id != id) throw new IOException("Mismatched IPC response");
        if (!response.Ok) throw new ServiceError(response.Error ?? "error_generic");
        return response.Payload is { ValueKind: not JsonValueKind.Null } data ? data.Deserialize<T>(JsonConfig.Options) : default;
    }
    private void ResetTick() { tickFrames?.Dispose(); tickPipe?.Dispose(); tickFrames = null; tickPipe = null; }
    public void Dispose() => ResetTick();
}
