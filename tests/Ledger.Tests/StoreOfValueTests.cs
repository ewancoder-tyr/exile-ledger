using Ledger.Core.Analytics;

namespace Ledger.Tests;

public class StoreOfValueTests
{
    private const int Div = 1, Ex = 2, Chaos = 3;

    /// <summary>One league: anchors plus 25 basket items that all double in Divines, plus item 100 moving by <paramref name="x"/>.</summary>
    private static IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>> League(double x, int hours = 72)
    {
        var d = new Dictionary<int, IReadOnlyList<PhaseValue>>
        {
            [Div] = [new(0, 1, 100, 0, 72), new(2, 1, 200, 0, 168)],
            [Ex] = [new(0, 0.01, 1, 1000, 72), new(2, 0.005, 1, 1000, 168)],
            [Chaos] = [new(0, 0.1, 10, 1000, 72), new(2, 0.1, 20, 1000, 168)],
            [100] = [new(0, 1, 100, 0, hours), new(2, x, 200 * x, 0, 168)], // no volume: outside the basket
        };
        for (var i = 0; i < 25; i++) d[200 + i] = [new(0, 1, 100, 10, 72), new(2, 2, 400, 10, 168)];
        return d;
    }

    [Fact]
    public void Divines_lose_purchasing_power_when_everything_else_doubles()
    {
        var c = StoreOfValue.Compare([League(1), League(1), League(1)], 0, 2, Div, Ex, Chaos);
        var div = c.Rows.Single(r => r.ItemId == Div);
        Assert.Equal(0, div.VsDiv, 6);
        Assert.Equal(-0.5, div.VsBasket, 2); // half the purchasing power
        Assert.Equal(1.0, div.VsEx, 2);      // 100 → 200 Ex
        Assert.Equal(-0.5, c.Rows.Single(r => r.ItemId == Ex).VsDiv, 6);
    }

    [Fact]
    public void Item_wins_only_if_its_worst_league_beats_divines_after_costs()
    {
        var always = StoreOfValue.Compare([League(1.5), League(1.2), League(3)], 0, 2, Div, Ex, Chaos);
        Assert.Equal(100, StoreOfValue.Best(always, id => id == 100, Div)!.ItemId);
        var once = StoreOfValue.Compare([League(1.5), League(0.9), League(3)], 0, 2, Div, Ex, Chaos);
        Assert.Equal(Div, StoreOfValue.Best(once, id => id == 100, Div)!.ItemId);
        var small = StoreOfValue.Compare([League(1.02), League(1.03), League(1.04)], 0, 2, Div, Ex, Chaos);
        Assert.Equal(Div, StoreOfValue.Best(small, id => id == 100, Div)!.ItemId); // gains smaller than the switching cost
    }

    [Fact]
    public void A_move_that_already_happened_does_not_count_again()
    {
        // Worst league +20%, median +50%: a pick from the phase's typical price.
        var c = StoreOfValue.Compare([League(1.5), League(1.2), League(3)], 0, 2, Div, Ex, Chaos);
        Assert.Equal(100, StoreOfValue.Best(c, id => id == 100, Div)!.ItemId);

        // Already 30% above its typical price this phase: the worst league leaves 1.2 / 1.3 − 1 ≈ −8%. Not a pick.
        var late = StoreOfValue.AdjustForMoveSoFar(c, new Dictionary<int, double> { [100] = 0.3 });
        var row = late.Rows.Single(r => r.ItemId == 100);
        Assert.Equal(0.3, row.MovedSoFar);
        Assert.Equal(1.5 / 1.3 - 1, row.VsDiv, 6);
        Assert.Equal(Div, StoreOfValue.Best(late, id => id == 100, Div)!.ItemId);

        // Below its typical price: more is left. Anchors are never adjusted.
        var cheap = StoreOfValue.AdjustForMoveSoFar(c, new Dictionary<int, double> { [100] = -0.2, [Div] = 0.5 });
        Assert.Equal(1.2 / 0.8 - 1, cheap.Rows.Single(r => r.ItemId == 100).LoVsDiv, 6);
        Assert.Null(cheap.Rows.Single(r => r.ItemId == Div).MovedSoFar);
    }

    [Fact]
    public void Thinly_traded_launch_prices_do_not_count()
    {
        var c = StoreOfValue.Compare([League(3, hours: 10), League(3, hours: 10), League(3, hours: 10)], 0, 2, Div, Ex, Chaos);
        Assert.DoesNotContain(c.Rows, r => r.ItemId == 100);
    }
}
