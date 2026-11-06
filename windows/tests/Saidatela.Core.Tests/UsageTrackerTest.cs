using Saidatela.Core.Data.Model;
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
public class GuardianCodeTest
{
    private static readonly GuardianCodeConfig Config = new("MTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTI", 8, 60, 3);

    [Theory]
    [InlineData(30, 59, "46119246")]
    [InlineData(30, 1111111109, "68084774")]
    [InlineData(30, 2000000000, "90698825")]
    [InlineData(60, 59, "18920136")]
    [InlineData(60, 1234567890, "16450756")]
    public void MatchesRfc6238Vectors(int period, long time, string code)
    {
        var config = Config with { PeriodSeconds = period, ToleranceSteps = 0 };
        Assert.Equal(time / period, GuardianCode.Verify(config, code, time, null));
    }

    [Fact]
    public void AcceptsTheToleranceWindowOnly()
    {
        const long counter = 1234567890 / 60;
        Assert.Equal(counter, GuardianCode.Verify(Config, "16450756", 1234567890 + 3 * 60, null));
        Assert.Equal(counter, GuardianCode.Verify(Config, "16450756", 1234567890 - 3 * 60, null));
        Assert.Null(GuardianCode.Verify(Config, "16450756", 1234567890 + 4 * 60, null));
        Assert.Null(GuardianCode.Verify(Config, "16450756", 1234567890 - 4 * 60, null));
    }

    [Fact]
    public void RejectsReplayedWrongAndMalformedCodes()
    {
        const long counter = 1234567890 / 60;
        Assert.Null(GuardianCode.Verify(Config, "16450756", 1234567890, counter));
        Assert.Null(GuardianCode.Verify(Config, "16450756", 1234567890, counter + 1));
        Assert.Equal(counter, GuardianCode.Verify(Config, "16450756", 1234567890, counter - 1));
        Assert.Null(GuardianCode.Verify(Config, "16450757", 1234567890, null));
        Assert.Null(GuardianCode.Verify(Config, "1645075", 1234567890, null));
        Assert.Null(GuardianCode.Verify(Config, "1645O756", 1234567890, null));
        Assert.Null(GuardianCode.Verify(Config with { Secret = "%%%" }, "16450756", 1234567890, null));
        Assert.Equal(counter, GuardianCode.Verify(Config, " 1645-0756 ", 1234567890, null));
    }
}
