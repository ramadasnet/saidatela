using System.Text.Json;
using System.Text.Json.Serialization;

namespace Saidatela.Core.Data.Api;

/// <summary>Wire and disk serialization shared by the client and stores.</summary>
public static class JsonConfig
{
    public static JsonSerializerOptions Options { get; } = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };
}
