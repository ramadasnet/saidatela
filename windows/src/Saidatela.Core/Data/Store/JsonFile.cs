using System.Collections.Concurrent;
using System.Text.Json;
using Saidatela.Core.Data.Api;

namespace Saidatela.Core.Data.Store;

/// <summary>Serializes in-process edits and atomically replaces a JSON file on the same volume.</summary>
internal sealed class JsonFile<T> where T : new()
{
    private static readonly ConcurrentDictionary<string, object> Gates = new();
    private readonly string path;
    private readonly object gate;
    public JsonFile(string directory, string name)
    {
        Directory.CreateDirectory(directory);
        path = Path.GetFullPath(Path.Combine(directory, name));
        gate = Gates.GetOrAdd(path, _ => new());
    }
    private T Load()
    {
        try { return JsonSerializer.Deserialize<T>(File.ReadAllText(path), JsonConfig.Options) ?? new(); }
        catch (FileNotFoundException) { return new(); }
        catch (JsonException) { return new(); }
    }
    public T Read() { lock (gate) return Load(); }
    public void Update(Func<T, T> update)
    {
        lock (gate)
        {
            var value = update(Load());
            var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                using (var stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    JsonSerializer.Serialize(stream, value, JsonConfig.Options);
                    stream.Flush(true);
                }
                File.Move(temporary, path, true);
            }
            finally { if (File.Exists(temporary)) File.Delete(temporary); }
        }
    }
    public void Clear() { lock (gate) { if (File.Exists(path)) File.Delete(path); } }
}
