using Ledger.Core;
using Ledger.Ingest.Scout;

namespace Ledger.Tests;

public class DataFreshnessTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Freshness_comes_from_the_newest_data_and_the_last_runs()
    {
        var h3 = TimeSpan.FromHours(3);
        Assert.Equal(Freshness.Ok, DataHealth.Of(Now, Now.AddHours(-1), h3, Now, null));
        // Fresh data stays ok even if a later run failed.
        Assert.Equal(Freshness.Ok, DataHealth.Of(Now, Now.AddHours(-1), h3, Now.AddHours(-2), Now));
        Assert.Equal(Freshness.Behind, DataHealth.Of(Now, Now.AddDays(-5), h3, Now, null));
        Assert.Equal(Freshness.Failing, DataHealth.Of(Now, Now.AddDays(-5), h3, Now.AddDays(-5), Now.AddMinutes(-3)));
        Assert.Equal(Freshness.Waiting, DataHealth.Of(Now, null, h3, null, null));
        Assert.Equal(Freshness.Failing, DataHealth.Of(Now, null, h3, null, Now));
    }

    [Fact]
    public void Scout_asks_only_for_the_missing_days_after_an_outage()
    {
        var now = Now.UtcDateTime;
        // Never fetched: the whole history.
        Assert.Equal(ScoutSync.MaxDays, ScoutSync.DaysDue(now, null, null, true, null));
        // Live, fetched 5 days ago, newest day 6 days ago: 6 days plus the overlap.
        Assert.Equal(6 + ScoutSync.OverlapDays, ScoutSync.DaysDue(now, now.AddDays(-5), now.Date.AddDays(-6), true, null));
        // Live, fetched an hour ago: not due.
        Assert.Null(ScoutSync.DaysDue(now, now.AddHours(-1), now.Date.AddDays(-1), true, null));
        // Ended 3 days ago, last fetched before the end: fetched once more...
        var end = now.AddDays(-3);
        Assert.NotNull(ScoutSync.DaysDue(now, end.AddDays(-1), end.Date.AddDays(-2), false, end));
        // ...and never again after that.
        Assert.Null(ScoutSync.DaysDue(now, now.AddHours(-1), end.Date, false, end));
        // Ended an hour ago: wait for poe2scout's last days to arrive.
        Assert.Null(ScoutSync.DaysDue(now, now.AddDays(-2), now.Date.AddDays(-2), false, now.AddHours(-1)));
        // Fetched before but no days stored: whole history, but only when due.
        Assert.Equal(ScoutSync.MaxDays, ScoutSync.DaysDue(now, now.AddDays(-2), null, true, null));
        Assert.Null(ScoutSync.DaysDue(now, now.AddHours(-2), null, true, null));
    }
}
