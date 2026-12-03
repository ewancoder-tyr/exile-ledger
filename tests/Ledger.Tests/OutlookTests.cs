using Ledger.Core.Analytics;

namespace Ledger.Tests;

public class OutlookTests
{
    [Fact]
    public void Expected_is_the_advice_score_after_costs()
    {
        // Hinekora's Lock-like: +455% median, 4 leagues, all agree. Advice scored it +172% before costs.
        var o = Outlook.From(4.55, 1.98, 5.57, 4, 1);
        Assert.Equal(Math.Exp(1.5 * 4 / 6.0) - 1, Math.Exp(Outlook.ShrunkLog(4.55, 4, 1)) - 1, 6);
        Assert.Equal((Math.Exp(1.0) * (1 - StoreOfValue.SwitchCost)) - 1, o.Expected, 6);
        Assert.Equal("high", o.Confidence);
    }

    [Fact]
    public void One_league_counts_for_little_and_split_leagues_for_nothing()
    {
        var single = Outlook.From(6.0, 6.0, 6.0, 1, 1);
        Assert.True(single.Expected < 0.6, "a +600% from one league counts for well under a tenth of itself");
        Assert.True(Outlook.From(3.0, 3.0, 3.0, 1, 1).Expected < Outlook.From(1.0, 0.5, 1.5, 5, 1).Expected,
            "a +300% from one league ranks below a +100% that five leagues agree on");
        Assert.Equal("low", single.Confidence);
        var split = Outlook.From(0.8, -0.5, 2, 4, 0.5);
        Assert.Equal(-StoreOfValue.SwitchCost, split.Expected, 6);
    }

    [Fact]
    public void Falls_stay_negative_and_the_divine_is_zero()
    {
        Assert.True(Outlook.From(-0.6, -0.8, -0.2, 5, 1).Expected < -0.3);
        Assert.True(Outlook.From(-1, -1, -1, 3, 1).Expected < 0);
        Assert.Equal(0, Outlook.Divine(5).Expected);
    }

    [Fact]
    public void Decide_ranks_each_verdict_by_its_purpose()
    {
        var input = new DecideInput(1, 3, -0.2, 0.01, 100, "c:1", null);
        static Asset A(string key, double median, double lo, int n) =>
            new(key, AssetKind.Currency, null, key, "g", 1, true, false, null, false, new Dictionary<int, AssetPrior> { [3] = new(median, lo, median * 2, n, 1) });
        var rows = Decide.Run([A("c:big1", 5, 1, 1), A("c:solid", 1, 0.5, 5), A("c:fall", -0.7, -0.9, 5), A("c:fall2", -0.3, -0.5, 5)], input);
        var buys = rows.Where(r => r.Decision == Decision.Buy).Select(r => r.Asset.Key).ToList();
        Assert.Equal("c:solid", buys[0]);
        var sells = rows.Where(r => r.Decision == Decision.SellNow).Select(r => r.Asset.Key).ToList();
        Assert.Equal(["c:fall", "c:fall2"], sells);
        Assert.All(rows.Where(r => r.Asset.Key != "c:big1"), r => Assert.NotNull(r.Expected));
        Assert.Null(rows.Single(r => r.Asset.Key == "c:big1").Expected); // one league: below the rules' minimum, no headline
    }
}
