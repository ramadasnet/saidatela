using Saidatela.Core.Domain;

namespace Saidatela.Core.Tests;

public class AutoLocationGuardTest
{
    private const long Now = 1_000_000;

    [Fact]
    public void FirstFixIsAccepted() => Assert.True(AutoLocationGuard.ShouldSend(Now, null, 0, 0, 50));

    [Fact]
    public void IntervalAndMovementAreGuarded()
    {
        var previous = new AutoLocationFix(Now, 0, 0, 20);
        Assert.False(AutoLocationGuard.ShouldSend(Now + 299_000, previous, 1, 1, 20));
        Assert.False(AutoLocationGuard.ShouldSend(Now + 300_000, previous, 0.0005, 0, 20));
        Assert.True(AutoLocationGuard.ShouldSend(Now + 300_000, previous, 0.001, 0, 20));
    }

    [Fact]
    public void CombinedAccuracyIsRequired()
    {
        var previous = new AutoLocationFix(Now, 0, 0, 100);
        Assert.False(AutoLocationGuard.ShouldSend(Now + 300_000, previous, 0.0015, 0, 100));
        Assert.True(AutoLocationGuard.ShouldSend(Now + 300_000, previous, 0.0019, 0, 100));
    }
}
