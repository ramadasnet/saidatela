using System.Text;
using System.Text.Json;
using Saidatela.Core.Data.Api;

namespace Saidatela.Core.Ipc;

/// <summary>One UTF-8 JSON object per line. A connection owns one reader and serializes its writes.</summary>
public sealed class JsonFraming : IDisposable
{
    private readonly StreamReader reader;
    private readonly Stream stream;
    private readonly SemaphoreSlim writes = new(1);
    public JsonFraming(Stream stream)
    {
        this.stream = stream;
        reader = new StreamReader(stream, new UTF8Encoding(false, true), false, 4096, leaveOpen: true);
    }
    public async Task Write<T>(T message, CancellationToken ct = default)
    {
        var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(message, JsonConfig.Options) + "\n");
        await writes.WaitAsync(ct);
        try { await stream.WriteAsync(bytes, ct); await stream.FlushAsync(ct); }
        finally { writes.Release(); }
    }
    public async Task<T?> Read<T>(CancellationToken ct = default)
    {
        var line = await reader.ReadLineAsync(ct);
        return line is null ? default : JsonSerializer.Deserialize<T>(line, JsonConfig.Options) ?? throw new JsonException("Empty IPC message");
    }
    public void Dispose() { reader.Dispose(); writes.Dispose(); }
}
