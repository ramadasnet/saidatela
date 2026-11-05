using System.ComponentModel;
using System.Globalization;
using System.Resources;

namespace Saidatela.App.Resources;

public sealed partial class Strings : INotifyPropertyChanged
{
    public static Strings Current { get; } = new();
    private readonly ResourceManager resources = new("Saidatela.App.Resources.Strings", typeof(Strings).Assembly);
    private readonly CultureInfo systemCulture = CultureInfo.CurrentUICulture;
    public CultureInfo Culture { get; private set; } = CultureInfo.CurrentUICulture;
    public event PropertyChangedEventHandler? PropertyChanged;
    public string this[string key] => resources.GetString(key, Culture) ?? resources.GetString("error_generic", Culture) ?? key;
    public string Format(string key, params object?[] args) => string.Format(Culture, this[key], args);
    public string Plural(string key, int count) => Format(key + (count == 1 ? "_one" : "_other"), count);
    public void Select(string? language)
    {
        Culture = string.IsNullOrEmpty(language) ? systemCulture : CultureInfo.GetCultureInfo(language);
        CultureInfo.CurrentCulture = Culture;
        CultureInfo.CurrentUICulture = Culture;
        CultureInfo.DefaultThreadCurrentCulture = Culture;
        CultureInfo.DefaultThreadCurrentUICulture = Culture;
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(""));
    }
}
