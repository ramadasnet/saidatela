namespace Saidatela.Core.Domain;

/// <summary>Warning thresholds include zero so exhausted allowance still warns while locked.</summary>
public static class AllowanceNotices
{
    public const int FifteenMinutes = 15 * 60;
    public const int FiveMinutes = 5 * 60;
    public static (bool Fifteen, bool Five) Crossed(int remainingSeconds) =>
        (remainingSeconds is >= 0 and <= FifteenMinutes, remainingSeconds is >= 0 and <= FiveMinutes);
}
