using System.Diagnostics;
using System.IO.Pipes;
using System.Text.Json;
using Saidatela.Core.Ipc;

namespace Saidatela.App;

internal static class InstanceRelay
{
    private static string Name { get { using var process = Process.GetCurrentProcess(); return $"Saidatela.App.{process.SessionId}"; } }
    internal static async Task Forward(string[] args)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(3));
        using var pipe = new NamedPipeClientStream(".", Name, PipeDirection.InOut, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
        await pipe.ConnectAsync(timeout.Token);
        using var frames = new JsonFraming(pipe, 8192);
        await frames.Write(args, timeout.Token);
    }
    internal static async Task Listen(Action<string[]> received, CancellationToken ct)
    {
        try
        {
            while (!ct.IsCancellationRequested)
            {
                using var pipe = new NamedPipeServerStream(Name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
                await pipe.WaitForConnectionAsync(ct);
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromSeconds(3));
                try { using var frames = new JsonFraming(pipe, 8192); if (await frames.Read<string[]>(timeout.Token) is { } args) received(args); }
                catch (Exception e) when (e is IOException or JsonException or OperationCanceledException) { }
            }
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { }
    }
}
