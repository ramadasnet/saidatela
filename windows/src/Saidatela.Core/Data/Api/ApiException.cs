namespace Saidatela.Core.Data.Api;

/// <summary>A server rejection, with localized text and optional retry delay.</summary>
public class ApiException(int statusCode, string message, int? retryAfterSeconds = null) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
    public int? RetryAfterSeconds { get; } = retryAfterSeconds;
    public bool IsUnauthorized => StatusCode == 401;
}
