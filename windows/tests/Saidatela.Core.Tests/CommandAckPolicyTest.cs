using Saidatela.Core.Data.Model;
using Saidatela.Core.Sync;

namespace Saidatela.Core.Tests;

public class CommandAckPolicyTest
{
    [Fact]
    public void FailedEffectNotHandled()
    {
        var result = CommandAckPolicy.Decide(false, null, new("failed", "location"));
        Assert.Equal(new("failed", "location"), result.Ack);
        Assert.False(result.MarkHandled);
        Assert.True(result.ReplaceQueuedAck);
    }
    [Fact]
    public void SuccessfulEffectHandled()
    {
        var result = CommandAckPolicy.Decide(false, null, new("ok"));
        Assert.True(result.MarkHandled);
        Assert.Equal("ok", result.Ack.Result);
    }
    [Fact]
    public void ResendKeepsQueuedFailure()
    {
        var result = CommandAckPolicy.Decide(true, new("c1", "failed", "location"), null);
        Assert.Equal(new("failed", "location"), result.Ack);
        Assert.False(result.ReplaceQueuedAck);
        Assert.False(result.MarkHandled);
    }
    [Fact]
    public void LostSuccessRequeued() =>
        Assert.Equal(new(new CommandAckRequest("ok"), false, true), CommandAckPolicy.Decide(true, null, null));
    [Fact]
    public void MissingEffectIsFailure() =>
        Assert.Equal("failed", CommandAckPolicy.Decide(false, null, null).Ack.Result);
}
