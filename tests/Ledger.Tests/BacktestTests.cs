using Ledger.Core.Analytics;

namespace Ledger.Tests;

public class BacktestTests
{
    private const int Div = 1, Ex = 2, Chaos = 3;

    private static IReadOnlyList<PhaseValue> Item(double start, double grow, double vol = 1000) =>
        Lifecycle.Phases.Select(p => new PhaseValue(p.Index, start * Math.Pow(grow, p.Index), start * Math.Pow(grow, p.Index) * 100, vol * 24 * 7, 24 * 7)).ToList();

    private static (int, IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>>) League(int id, double itemGrowth) =>
        (id, new Dictionary<int, IReadOnlyList<PhaseValue>>
        {
            [Div] = Item(1, 1), [Ex] = Item(0.01, 0.8), [Chaos] = Item(0.02, 1.1),
            [10] = Item(0.5, itemGrowth),
        });

    private static readonly Dictionary<int, string> Names = new() { [Div] = "Divine", [Ex] = "Exalted", [Chaos] = "Chaos", [10] = "Thing" };

    [Fact]
    public void A_consistent_pattern_is_predicted_exactly_and_followed_picks_win()
    {
        var leagues = Enumerable.Range(1, 5).Select(i => League(100 + i, 1.5)).ToList();
        var (preds, picks, holds) = Backtest.Run(leagues, Names, (Div, Ex, Chaos));
        var loo = preds.Where(p => p.Mode == BacktestMode.LeaveOneOut && p.ItemId == 10).ToList();
        Assert.Equal(5 * 21, loo.Count); // every league, every span
        Assert.All(loo, p => Assert.Equal(0, p.Error, 9));
        var s = Backtest.Summarize(loo, picks.Where(p => p.Mode == BacktestMode.LeaveOneOut).ToList(), []);
        Assert.Equal(1, s.DirectionHit);
        Assert.Equal(1, s.Coverage);
        Assert.True(s.Picks > 0);
        Assert.Equal(1, s.PickHit);
        Assert.True(s.PickMedianGain > 0.4); // +50% per phase, after costs
        Assert.Contains(holds, h => h.ItemId == 10 && h.Switched && h.Net > 0);
    }

    [Fact]
    public void A_league_that_breaks_the_pattern_shows_up_as_a_miss_and_an_error()
    {
        // Four leagues double the item each phase; the fifth halves it. Predicting the fifth from the others goes wrong.
        var leagues = Enumerable.Range(1, 4).Select(i => League(100 + i, 2.0)).Append(League(105, 0.5)).ToList();
        var (preds, picks, _) = Backtest.Run(leagues, Names, (Div, Ex, Chaos));
        var odd = preds.Where(p => p.Mode == BacktestMode.LeaveOneOut && p.League == 105 && p.ItemId == 10 && p.From == 0 && p.To == 1).Single();
        Assert.Equal(1.0, odd.Predicted, 9);   // others: ×2
        Assert.Equal(-0.5, odd.Actual, 9);     // it halved
        Assert.False(odd.DirectionRight);
        Assert.Equal(-0.75, odd.Error, 9);     // ended at a quarter of the predicted level
        Assert.False(odd.InRange);
        Assert.Contains(picks, p => p.League == 105 && p.ItemId == 10 && p.Side == AdviceSide.Buy && !p.Hit && p.Gain < 0);
    }

    [Fact]
    public void Forward_mode_never_uses_later_leagues()
    {
        var leagues = Enumerable.Range(1, 4).Select(i => League(100 + i, 1.5)).ToList();
        var (preds, _, _) = Backtest.Run(leagues, Names, (Div, Ex, Chaos));
        var fwd = preds.Where(p => p.Mode == BacktestMode.Forward).ToList();
        Assert.DoesNotContain(fwd, p => p.League is 101 or 102); // fewer than two earlier leagues
        Assert.All(fwd.Where(p => p.League == 103), p => Assert.Equal(2, p.N));
        Assert.All(fwd.Where(p => p.League == 104), p => Assert.Equal(3, p.N));
    }

    [Fact]
    public void Quantiles_interpolate()
    {
        Assert.Equal(2.5, Backtest.Quantile([1, 2, 3, 4], 0.5), 9);
        Assert.Equal(1.3, Backtest.Quantile([1, 2, 3, 4], 0.1), 9);
    }
}
