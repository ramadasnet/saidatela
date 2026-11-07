using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using Saidatela.Core.Data.Model;

namespace Saidatela.Core.Domain;

/// <summary>Offline verifier for RFC 6238 (HMAC-SHA256) guardian codes (docs/device-api.md "Guardian codes").</summary>
public static class GuardianCode
{
    /// <summary>Strips spaces and dashes; returns null when anything else is not a digit.</summary>
    public static string? Normalize(string? input)
    {
        var digits = (input ?? "").Where(c => c is not (' ' or '-')).ToArray();
        return digits.Length > 0 && digits.All(char.IsAsciiDigit) ? new string(digits) : null;
    }

    public static string Generate(byte[] key, long counter, int digits)
    {
        Span<byte> message = stackalloc byte[8];
        BinaryPrimitives.WriteInt64BigEndian(message, counter);
        var hash = HMACSHA256.HashData(key, message);
        var offset = hash[31] & 0x0f;
        var value = (hash[offset] & 0x7f) << 24 | hash[offset + 1] << 16 | hash[offset + 2] << 8 | hash[offset + 3];
        return (value % (long)Math.Pow(10, digits)).ToString(new string('0', digits));
    }

    /// <summary>Returns the matched counter, or null when the code is wrong, expired or not newer than <paramref name="lastCounter"/>.</summary>
    public static long? Verify(GuardianCodeConfig config, string? input, long unixSeconds, long? lastCounter)
    {
        if (config.Digits is < 1 or > 10 || config.PeriodSeconds <= 0 || config.ToleranceSteps < 0 || Key(config.Secret) is not { Length: > 0 } key) return null;
        var code = Normalize(input);
        if (code is null || code.Length != config.Digits) return null;
        var expected = Encoding.ASCII.GetBytes(code);
        var current = (long)Math.Floor(unixSeconds / (double)config.PeriodSeconds);
        long? matched = null;
        for (var counter = current - config.ToleranceSteps; counter <= current + config.ToleranceSteps; counter++)
        {
            if (counter < 0 || counter <= (lastCounter ?? -1)) continue;
            if (CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Generate(key, counter, config.Digits)), expected)) matched ??= counter;
        }
        return matched;
    }

    private static byte[]? Key(string secret)
    {
        var base64 = secret.Replace('-', '+').Replace('_', '/');
        try { return Convert.FromBase64String(base64.PadRight(base64.Length + (4 - base64.Length % 4) % 4, '=')); }
        catch (FormatException) { return null; }
    }
}
