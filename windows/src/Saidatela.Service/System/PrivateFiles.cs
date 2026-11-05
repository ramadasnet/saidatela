using System.Text.Json;
using Saidatela.Core.Data.Api;

namespace Saidatela.Service.System;

internal static class PrivateFiles
{
    internal static void Write<T>(string path, T value)
    {
        var temporary = path + ".tmp";
        using (var stream = new FileStream(temporary, FileMode.Create, FileAccess.Write, FileShare.None))
        {
            JsonSerializer.Serialize(stream, value, JsonConfig.Options);
            stream.Flush(true);
        }
        File.Move(temporary, path, true);
    }
    internal static T? Read<T>(string path) => File.Exists(path) ? JsonSerializer.Deserialize<T>(File.ReadAllText(path), JsonConfig.Options) : default;
}
