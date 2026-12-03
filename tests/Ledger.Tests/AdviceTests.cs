using Ledger.Core.Analytics;

namespace Ledger.Tests;

public class AdviceTests
{
    private static AdviceInput Item(int id, SeasonalPrior? s = null, HoldPrior? h = null, double? chg7d = 0, double? z = 0,
        double vol = 100, bool ex = false) =>
        new(id, $"item {id}", ex, false, 1, chg7d, z, 50, vol, 24, s, h);

    [Fact]
    public void Exalted_and_chaos_go_to_the_currency_line_not_the_lists()
    {
        var (buy, sell, currency) = Advice.Rank([Item(1, S(0.5)), Item(6, S(-0.4), ex: true, vol: 0)], 20, 10, true);
        Assert.Equal([1], buy.Select(p => p.ItemId));
        Assert.Empty(sell);
        Assert.Equal(6, Assert.Single(currency).ItemId);
    }

    private static SeasonalPrior S(double median, int n = 5, double agree = 1) => new("day 3–7", "day 7–14", median, median - 0.2, median + 0.2, n, agree);

    [Fact]
    public void Picks_need_a_prior_backed_by_enough_agreeing_leagues()
    {
        var (buy, sell, _) = Advice.Rank([
            Item(1, S(0.8)),                 // strong, 5/5 leagues
            Item(2, S(0.8, n: 2)),           // too few leagues
            Item(3, S(0.8, agree: 0.5)),     // leagues disagree
            Item(4, S(0.05)),                // too small to be worth a trade
            Item(5, S(-0.5)),                // falls
            Item(6),                         // no prior at all
        ], minVolDivPerDay: 20, top: 10, liveMarket: true);

        Assert.Equal([1], buy.Select(p => p.ItemId));
        Assert.Equal([5], sell.Select(p => p.ItemId));
        Assert.Contains("5/5 leagues agree", buy[0].Factors[0].Text);
    }

    [Fact]
    public void Thin_markets_are_left_out_and_more_agreement_ranks_higher()
    {
        var (buy, _, _) = Advice.Rank([Item(1, S(0.8), vol: 5), Item(2, S(0.5, agree: 0.8)), Item(3, S(0.5))], 20, 10, true);
        Assert.Equal([3, 2], buy.Select(p => p.ItemId));
    }

    [Fact]
    public void A_stretched_price_weakens_a_buy_but_never_flips_its_side()
    {
        var calm = Advice.Score(Item(1, S(0.5)), true)!;
        var spiked = Advice.Score(Item(1, S(0.5), z: 3.5), true)!;
        Assert.True(spiked.Score < calm.Score);
        Assert.Equal(AdviceSide.Buy, spiked.Side);
        Assert.Null(Advice.Score(Item(1, S(0.12, n: 3, agree: 0.67), chg7d: -0.6, z: 0), true)); // weak buy, falling hard all week: dropped
    }

    [Fact]
    public void Exalted_falling_against_divine_reads_as_convert_to_divine_and_holds_are_the_fallback()
    {
        var ex = Advice.Score(Item(6, S(-0.6), ex: true), true)!;
        Assert.Equal(AdviceSide.Sell, ex.Side);
        Assert.StartsWith("Convert spare Exalted Orbs to Divines", ex.Headline);

        var hold = Advice.Score(Item(7, h: new HoldPrior(90, 0.3, -0.1, 0.8, 0.8, 4)), false)!;
        Assert.Equal(AdviceSide.Buy, hold.Side);
        Assert.Equal("next 90 days", hold.Horizon);
    }
}
