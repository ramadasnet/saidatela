using Saidatela.Core.Data.Model;

namespace Saidatela.Core.Sync;

/// <summary>Failed effects remain retryable; a queued failure must not become a false success.</summary>
public static class CommandAckPolicy
{
    public record Decision(CommandAckRequest Ack, bool MarkHandled, bool ReplaceQueuedAck);
    public static Decision Decide(bool alreadyHandled, PendingCommandAck? queued, CommandAckRequest? effect)
    {
        if (alreadyHandled)
            return queued is not null ? new(new(queued.Result, queued.Error), false, false) : new(new("ok"), false, true);
        var ack = effect ?? new CommandAckRequest("failed", "Command effect failed");
        return new(ack, ack.Result == "ok", true);
    }
}
