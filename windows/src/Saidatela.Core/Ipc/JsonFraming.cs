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
    private readonly int maxLineLength;
    public JsonFraming(Stream stream, int maxLineLength = 65536)
    {
        this.stream = stream;
        this.maxLineLength = maxLineLength;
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
        var line = new StringBuilder();
        var character = new char[1];
        while (await reader.ReadAsync(character.AsMemory(), ct) != 0)
        {
            if (character[0] == '\n') return JsonSerializer.Deserialize<T>(line.ToString(), JsonConfig.Options) ?? throw new JsonException("Empty IPC message");
            if (line.Length >= maxLineLength) throw new JsonException("IPC message too large");
            line.Append(character[0]);
        }
        if (line.Length != 0) throw new JsonException("Incomplete IPC message");
        return default;
    }
    public void Dispose() { reader.Dispose(); writes.Dispose(); }
}
