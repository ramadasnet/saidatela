using Saidatela.Core.Domain;

namespace Saidatela.Core.Tests;

public class UsageTrackerTest
{
    [Fact]
    public void CountsOnlyWhenStarted()
    {
        var tracker = new UsageTracker();
        tracker.Start(0);
        Assert.True(tracker.IsCounting);
        Assert.Equal(10, tracker.Snapshot(10000));
        tracker.Stop(10000);
        Assert.False(tracker.IsCounting);
        Assert.Equal(10, tracker.Snapshot(50000));
        tracker.Start(50000);
        Assert.Equal(15, tracker.Snapshot(55000));
    }
    [Fact]
    public void StartIdempotentStopWithoutStartNoOp()
    {
        var tracker = new UsageTracker(5);
        tracker.Stop(1000);
        Assert.Equal(5, tracker.Snapshot(1000));
        tracker.Start(1000);
        tracker.Start(4000);
        Assert.Equal(8, tracker.Snapshot(4000));
    }
    [Fact]
    public void ResetKeepsCounting()
    {
        var tracker = new UsageTracker(100);
        tracker.Start(0);
        tracker.Reset(0, 20000);
        Assert.True(tracker.IsCounting);
        Assert.Equal(3, tracker.Snapshot(23000));
    }
    [Fact]
    public void FractionsAndBackwardClock()
    {
        var tracker = new UsageTracker();
        tracker.Start(1000);
        Assert.Equal(0, tracker.Snapshot(0));
        tracker.Stop(1500);
        tracker.Start(2000);
        tracker.Stop(2500);
        Assert.Equal(1, tracker.Snapshot(3000));
    }
}
public class AllowanceNoticesTest
{
    [Theory]
    [InlineData(901, false, false)]
    [InlineData(900, true, false)]
    [InlineData(301, true, false)]
    [InlineData(300, true, true)]
    [InlineData(0, true, true)]
    [InlineData(-1, false, false)]
    public void ThresholdsIncludeExhaustion(int seconds, bool fifteen, bool five) =>
        Assert.Equal((fifteen, five), AllowanceNotices.Crossed(seconds));
}
public class PinHasherTest
{
    [Theory]
    [InlineData("1234", true)]
    [InlineData("12345678", true)]
    [InlineData("123", false)]
    [InlineData("123456789", false)]
    [InlineData("12a4", false)]
    [InlineData("", false)]
    public void Validation(string pin, bool valid) => Assert.Equal(valid, PinHasher.IsValidPin(pin));
    [Fact]
    public void HashAndVerification()
    {
        var salt = PinHasher.NewSalt();
        Assert.Equal(16, Convert.FromBase64String(salt).Length);
        var hash = PinHasher.Hash("2468", salt);
        Assert.Equal(64, hash.Length);
        Assert.Equal(hash, PinHasher.Hash("2468", salt));
        Assert.NotEqual(hash, PinHasher.Hash("2468", PinHasher.NewSalt()));
        Assert.True(PinHasher.Verify("2468", salt, hash));
        Assert.False(PinHasher.Verify("2469", salt, hash));
        Assert.False(PinHasher.Verify("2468", salt, ""));
        Assert.Equal("35c56314f89066056408d6d269daf9e69217b9953215f286eec86cec3076271a", PinHasher.Hash("1234", "salt"));
    }
}
