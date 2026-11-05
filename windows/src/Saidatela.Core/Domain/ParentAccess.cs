using System.Security.Cryptography;

namespace Saidatela.Core.Domain;

public record AgentIdentity(string UserSid, int SessionId, bool IsAdmin)
{
    public string Key => $"{UserSid}:{SessionId}";
}

/// <summary>Session-bound parent capabilities and a device-wide offline PIN attempt limit.</summary>
public sealed class ParentAccess(Func<long>? clock = null)
{
    private readonly Func<long> now = clock ?? (() => Environment.TickCount64);
    private readonly Dictionary<string, (string Owner, long Expires, bool Code)> tokens = [];
    private readonly object gate = new();
    private int failures;
    private long lockedUntil;
    private long nextLockout = 30_000;

    public void VerifyPin(string pin, Func<string, bool> verify)
    {
        lock (gate)
        {
            if (now() < lockedUntil) throw new InvalidOperationException("pin_locked");
            if (pin is null || !PinHasher.IsValidPin(pin) || !verify(pin))
            {
                if (++failures >= 5)
                {
                    failures = 0;
                    lockedUntil = now() + nextLockout;
                    nextLockout = Math.Min(30 * 60_000, nextLockout * 2);
                }
                throw new InvalidOperationException("wrong_pin");
            }
            failures = 0;
            lockedUntil = 0;
            nextLockout = 30_000;
        }
    }

    public string Issue(AgentIdentity identity, bool withCode)
    {
        lock (gate)
        {
            foreach (var key in tokens.Where(t => t.Value.Expires <= now() || t.Value.Owner == identity.Key).Select(t => t.Key).ToArray()) tokens.Remove(key);
            var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
            tokens[token] = (identity.Key, now() + 15 * 60_000, withCode);
            return token;
        }
    }

    public bool Require(AgentIdentity identity, string? token, bool consume = false)
    {
        lock (gate)
        {
            if (token is null || !tokens.TryGetValue(token, out var grant) || grant.Expires <= now() || grant.Owner != identity.Key)
                throw new UnauthorizedAccessException("parent_token_required");
            if (consume) tokens.Remove(token);
            return grant.Code;
        }
    }

    public void Clear() { lock (gate) { tokens.Clear(); failures = 0; lockedUntil = 0; nextLockout = 30_000; } }
}
