namespace Saidatela.Core.Domain;

/// <summary>Movement baseline: the last accepted position (automatic or manual). <c>At</c> is only the time of the last accepted automatic report, 0 when none.</summary>
public record AutoLocationFix(long At, double Latitude, double Longitude, double AccuracyMeters);

/// <summary>Client-side copy of the automatic location upload guard.</summary>
public static class AutoLocationGuard
{
    public const long MinimumIntervalMillis = 5 * 60_000L;
    public const double MinimumDistanceMeters = 100;

    public static bool ShouldSend(long now, AutoLocationFix? previous, double latitude, double longitude, double accuracyMeters)
    {
        if (previous is not null && now - previous.At < MinimumIntervalMillis) return false;
        if (previous is null) return true;
        return DistanceMeters(previous.Latitude, previous.Longitude, latitude, longitude) > Math.Max(MinimumDistanceMeters, previous.AccuracyMeters + accuracyMeters);
    }

    public static double DistanceMeters(double fromLatitude, double fromLongitude, double toLatitude, double toLongitude)
    {
        const double radians = Math.PI / 180;
        var latitude = (toLatitude - fromLatitude) * radians;
        var longitude = (toLongitude - fromLongitude) * radians;
        var firstLatitude = fromLatitude * radians;
        var secondLatitude = toLatitude * radians;
        var a = Math.Pow(Math.Sin(latitude / 2), 2) + Math.Cos(firstLatitude) * Math.Cos(secondLatitude) * Math.Pow(Math.Sin(longitude / 2), 2);
        return 6_371_000 * 2 * Math.Asin(Math.Sqrt(Math.Min(1, a)));
    }
}
