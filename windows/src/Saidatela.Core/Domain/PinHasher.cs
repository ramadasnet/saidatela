using System.Security.Cryptography;
using System.Text;

namespace Saidatela.Core.Domain;

/// <summary>Android-compatible salted SHA-256 PIN hashes; the PIN itself is never stored.</summary>
public static class PinHasher
{
    public static bool IsValidPin(string pin) => pin.Length is >= 4 and <= 8 && pin.All(char.IsDigit);
    public static string NewSalt() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(16));
    public static string Hash(string pin, string salt) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{salt}:{pin}"))).ToLowerInvariant();
    public static bool Verify(string pin, string salt, string expectedHash) =>
        CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(Hash(pin, salt)), Encoding.UTF8.GetBytes(expectedHash));
}
