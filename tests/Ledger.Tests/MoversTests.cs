using Ledger.Core.Analytics;

namespace Ledger.Tests;

public class MoversTests
{
    private const long H = 3600;
    private const long AsOf = 1_000_000 * H;

    private static MoverObs Obs(long hoursAgo, double div, long units = 10) =>
        new(AsOf - hoursAgo * H, div, div * 400, units, units * div * 400);

    [Fact]
    public void Change_compares_medians_at_both_ends_of_the_window()
    {
        var w = MoverWindow.Parse("7d")!;
        // 1 Div a week ago (one absurd hour among them), 2 Div now.
        var obs = new List<MoverObs>();
        for (var h = 168; h < 168 + 24; h++) obs.Add(Obs(h, h == 170 ? 0.0001 : 1.0));
        for (var h = 0; h < 168; h++) obs.Add(Obs(h, 2.0));

        var s = Movers.Compute(obs, AsOf, w)!.Value;
        Assert.Equal(1.0, s.Change!.Value, 6);
        Assert.Equal(168, s.HoursTraded);
        Assert.Equal(168 * 10 * 2.0, s.VolDiv, 6);
        Assert.True(Movers.IsLiquid(s, w, 5, AsOf));
    }

    [Fact]
    public void Too_few_hours_at_the_start_means_no_change_and_not_liquid()
    {
        var w = MoverWindow.Parse("24h")!;
        var obs = new List<MoverObs> { Obs(24, 0.001), Obs(25, 0.001), Obs(2, 5), Obs(1, 5), Obs(0, 5) };
        var s = Movers.Compute(obs, AsOf, w)!.Value;
        Assert.Null(s.Change);
        Assert.False(Movers.IsLiquid(s, w, 5, AsOf));
    }

    [Fact]
    public void Unknown_window_is_rejected_and_default_is_24h()
    {
        Assert.Null(MoverWindow.Parse("1y"));
        Assert.Equal("24h", MoverWindow.Parse(null)!.Key);
        Assert.Equal(336, MoverWindow.Parse("14D")!.Hours);
    }
}

public class MoversLotTests
{
    [Fact]
    public void One_big_odd_lot_does_not_set_the_price()
    {
        const long H = 3600, asOf = 2_000_000 * H;
        var w = MoverWindow.Parse("24h")!;
        // Typical 0.15 Div in 1-2 unit fills; one hour of 10 units dumped for 1 Ex (0.0002 Div), at both ends.
        var obs = new List<MoverObs>();
        foreach (var start in new[] { 0L, 24L })
            for (var h = start; h < start + 6; h++)
            {
                var dump = h == start + 2;
                obs.Add(new MoverObs(asOf - h * H, dump ? 0.0002 : 0.15, dump ? 0.1 : 60, dump ? 10 : 1, dump ? 1 : 60));
            }
        var s = Movers.Compute(obs, asOf, w)!.Value;
        Assert.Equal(0.15, s.PriceNow, 6);
        Assert.Equal(0.0, s.Change!.Value, 6);
    }
}
