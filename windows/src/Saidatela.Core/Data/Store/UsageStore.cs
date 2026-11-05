namespace Saidatela.Core.Data.Store;

public record Usage
{
    public string Date { get; init; } = "";
    public int UsedSeconds { get; init; }
    public int LocalUsedAtSync { get; init; }
    public int ServerUsedAtSync { get; init; }
    public Dictionary<string, int> AppSeconds { get; init; } = [];
    public HashSet<string> Notified { get; init; } = [];
}

/// <summary>Family-date counters, per-app totals and once-per-day notification flags.</summary>
public sealed class UsageStore(string directory)
{
    private readonly JsonFile<Usage> file = new(directory, "usage.json");
    public const string FlagAllowance15 = "allowance15", FlagAllowance5 = "allowance5", FlagWindow15 = "window15", FlagWindow5 = "window5";
    public Usage Read() => file.Read();
    public void SetUsedSeconds(string date, int usedSeconds, Dictionary<string, int>? appSeconds = null) =>
        file.Update(s =>
        {
            if (s.Date != date) s = new Usage { Date = date };
            return s with { UsedSeconds = usedSeconds, AppSeconds = appSeconds is null ? s.AppSeconds : new(appSeconds) };
        });
    public void MarkSynced(string date, int localUsed, int serverUsed) =>
        file.Update(s => s.Date == date ? s with { LocalUsedAtSync = localUsed, ServerUsedAtSync = serverUsed } : s);
    public bool MarkNotified(string date, string flag)
    {
        var added = false;
        file.Update(s =>
        {
            var key = date + ":" + flag;
            added = !s.Notified.Contains(key);
            var flags = s.Notified.Where(f => f.StartsWith(date + ":", StringComparison.Ordinal)).ToHashSet();
            flags.Add(key);
            return s with { Notified = flags };
        });
        return added;
    }
    public void Clear() => file.Clear();
}
