using System.Reflection;

namespace Saidatela.Core;

/// <summary>Build-time settings, overridable through MSBuild properties or environment variables.</summary>
public static class BuildConfig
{
    private static string Read(string key, string fallback) =>
        typeof(BuildConfig).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
            .FirstOrDefault(a => a.Key == key)?.Value is { Length: > 0 } value ? value : fallback;
    private static int ReadInt(string key, int fallback) =>
        int.TryParse(Read(key, ""), out var value) && value > 0 ? value : fallback;
    public static string ApiBaseUrl => Read("SdtApiBaseUrl", "http://localhost:3010");
    public static string PairScheme => Read("SdtPairScheme", "saidatela");
    public static int HeartbeatActiveSeconds => ReadInt("SdtHeartbeatActiveSeconds", 60);
    public static int HeartbeatIdleMinutes => ReadInt("SdtHeartbeatIdleMinutes", 15);
    public static int AppsSyncHours => ReadInt("SdtAppsSyncHours", 24);
    public static int LocationTimeoutSeconds => ReadInt("SdtLocationTimeoutSeconds", 30);
    public static string DohBaseUrl => Read("SdtDohBaseUrl", "https://dns.nextdns.io");
    public static int IdleThresholdSeconds => ReadInt("SdtIdleThresholdSeconds", 300);

    /// <summary>Production traffic must use TLS; debug builds also allow local HTTP.</summary>
    public static bool IsAllowedOrigin(Uri uri) =>
        uri.IsAbsoluteUri && (uri.Scheme == Uri.UriSchemeHttps
#if DEBUG
            || uri.Scheme == Uri.UriSchemeHttp
#endif
        );
}
