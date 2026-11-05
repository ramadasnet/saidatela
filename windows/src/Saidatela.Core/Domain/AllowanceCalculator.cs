using Saidatela.Core.Data.Model;

namespace Saidatela.Core.Domain;

/// <summary>Combines the child's server total with usage counted locally since the last sync.</summary>
public static class AllowanceCalculator
{
    public record EffectiveAllowance(string Date, int? LimitSeconds, int ExtraSeconds, int UsedSeconds, int? RemainingSeconds, TimeWindow? Window, bool Holiday);
    public static EffectiveAllowance Effective(DeviceState state, DateOnly today, string localDate, int localUsedSeconds, int localUsedAtSync)
    {
        var key = TimeRules.FormatDate(today);
        var local = key == localDate ? localUsedSeconds : 0;
        var anchor = key == localDate ? localUsedAtSync : 0;
        if (state.Allowance.Date == key)
        {
            var a = state.Allowance;
            var used = a.UsedSeconds + Math.Max(0, local - anchor);
            return new(key, a.DailyLimitSeconds, a.ExtraSeconds, used,
                TimeRules.RemainingSeconds(a.DailyLimitSeconds, a.ExtraSeconds, used), state.Window, a.Holiday);
        }
        var rules = TimeRules.RulesFor(state.Config, today);
        return new(key, rules.LimitSeconds, 0, local, TimeRules.RemainingSeconds(rules.LimitSeconds, 0, local), rules.Window, rules.Holiday);
    }
}
