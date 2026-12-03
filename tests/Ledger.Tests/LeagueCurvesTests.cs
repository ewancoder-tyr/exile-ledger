using Ledger.Core.Analytics;

namespace Ledger.Tests;

public class LeagueCurvesTests
{
    private static List<DayPoint> League(double start, Func<int, double> growth) =>
        Enumerable.Range(0, 30).Select(d => new DayPoint(d, start * growth(d), start * growth(d) * 100, 24)).ToList();

    [Fact]
    public void Leagues_with_different_price_levels_share_one_scale()
    {
        // Two leagues at very different price levels that both double by day 20: the band says ×2 there.
        var band = LeagueCurves.Band([League(0.01, d => d >= 20 ? 2 : 1), League(5, d => d >= 20 ? 2 : 1), League(1, d => d >= 20 ? 3 : 1)]);
        var day20 = band.Single(b => b.Day == 20);
        Assert.Equal(2, day20.Median, 6);
        Assert.Equal(2, day20.Lo, 6);
        Assert.Equal(3, day20.Hi, 6);
        Assert.Equal(1, band.Single(b => b.Day == 0).Median, 6);
    }

    [Fact]
    public void Thin_days_and_lone_leagues_are_left_out()
    {
        var thin = League(1, _ => 1).Select(p => p with { HoursTraded = 2 }).ToList();
        Assert.Null(LeagueCurves.StartLevel(thin));
        Assert.Empty(LeagueCurves.Band([League(1, _ => 1)])); // one league is not a band
    }
}
