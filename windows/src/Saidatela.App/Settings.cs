using System.Text.Json;
using Saidatela.App.Resources;

namespace Saidatela.App;

internal record UserSettings(string? Language = null);
internal static class Settings
{
    private static readonly string PathName = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Saidatela", "settings.json");
    internal static UserSettings Current { get; private set; } = new();
    internal static void Load()
    {
        try { if (File.Exists(PathName)) Current = JsonSerializer.Deserialize<UserSettings>(File.ReadAllText(PathName)) ?? new(); }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { }
        if (Current.Language is not (null or "en" or "de" or "pt-BR")) Current = new();
        Strings.Current.Select(Current.Language);
    }
    internal static void SetLanguage(string? language)
    {
        Current = new(language);
        Strings.Current.Select(language);
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(PathName)!);
            File.WriteAllText(PathName + ".tmp", JsonSerializer.Serialize(Current));
            File.Move(PathName + ".tmp", PathName, true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }
}
