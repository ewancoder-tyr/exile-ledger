using Ledger.Core;
using Ledger.Core.Analytics;

namespace Ledger.Tests;

/// <summary>The Exalt and Chaos views: the same rules with the Exalted or the Chaos Orb as the yardstick.</summary>
public class UnitTests
{
    private const int Div = 1, Ex = 2, Chaos = 4;
    private static readonly Rates R = new(250, 10);

    [Fact]
    public void Defaults_to_divines_and_restores_after_the_scope()
    {
        Assert.False(Unit.IsEx);
        using (Unit.Use("ex"))
        {
            Assert.Equal(("Ex", "Div", 250.0, 2.0), (Unit.Short, Unit.OtherShort, Unit.PerDiv(R), Unit.Other(500, R)));
            using (Unit.Use(null)) Assert.Equal(("Div", 1.0, 500.0), (Unit.Short, Unit.PerDiv(R), Unit.Other(2, R)));
            using (Unit.Use("chaos")) Assert.Equal(("Chaos", "Ex", "Div", 10.0, 250.0), (Unit.Short, Unit.OtherShort, Unit.ThirdShort, Unit.PerDiv(R), Unit.Other(10, R)));
            Assert.True(Unit.IsEx);
        }
        Assert.False(Unit.IsEx);
    }

    [Fact]
    public async Task Flows_with_the_request_and_does_not_leak_between_them()
    {
        async Task<string> Request(string? unit)
        {
            using var _ = Unit.Use(unit);
            await Task.Delay(5);
            return Unit.Short;
        }
        Assert.Equal(["Ex", "Div", "Ex", "Chaos"], await Task.WhenAll(Request("ex"), Request("nonsense"), Request("EX"), Request("Chaos")));
    }

    [Fact]
    public void Prices_are_written_in_exalted_even_above_one_divine()
    {
        Assert.Equal(("2 Div", "50 Ex"), (Loot.Price(2, R), Loot.Price(0.2, R)));
        using (Unit.Use("ex")) Assert.Equal(("500 Ex", "0.25 Ex"), (Loot.Price(500, R), Loot.Price(0.25, R)));
        using (Unit.Use("chaos")) Assert.Equal(("20 Chaos", "0.09 Chaos"), (Loot.Price(20, R), Loot.Price(0.09, R)));
    }

    [Fact]
    public void Moves_carry_their_own_agreement_in_exalted()
    {
        // Falls in Div in both leagues, rises in Ex in both.
        static IReadOnlyList<PhaseValue> L(double exB) => [new(0, 1, 100, 1, 48), new(1, 0.8, exB, 1, 48)];
        var m = Lifecycle.Moves([L(130), L(150)]).Single();
        Assert.True(m.MedianDiv < 0 && m.MedianEx > 0);
        Assert.Equal((1.0, 1.0), (m.Agree, m.AgreeEx));
        Assert.Equal(0.5, Lifecycle.Moves([L(130), L(90)]).Single().AgreeEx);
    }

    private static Asset Anchor(string key, int id, double price, Dictionary<int, AssetPrior> moves) =>
        new(key, AssetKind.Currency, id, key, "Currency", price, true, true, null, false, moves);

    [Fact]
    public void Exalted_is_not_called_a_safe_store_when_it_loses_buying_power()
    {
        using var _ = Unit.Use("ex");
        var input = new DecideInput(1, 2, -0.26, 10, 250, "c:2", null);
        var ex = Decide.One(Anchor("c:2", Ex, 1, []), input);
        Assert.Equal(Decision.SellNow, ex.Decision);
        Assert.Contains("lose 26%", ex.Reason);
        Assert.Equal(Decision.Store, Decide.One(Anchor("c:2", Ex, 1, []), input with { DivVsBasket = 0.02 }).Decision);

        var div = Decide.One(Anchor("c:1", Div, 250, new() { [2] = new(0.68, 0.15, 1.1, 5, 1) }), input);
        Assert.Equal(Decision.Buy, div.Decision);
        Assert.Contains("in Exalts", div.Reason);
        Assert.DoesNotContain("Divines", div.Reason);
    }

    [Fact]
    public void Today_sells_a_campaign_stack_for_exalts()
    {
        using var _ = Unit.Use("ex");
        var market = new Dictionary<int, MarketQuote> { [10] = new(10, "Orb of Transmutation", 0.25, 100_000) };
        var pick = new AdvicePick(10, "Orb of Transmutation", AdviceSide.Sell, -0.3, "why", -0.26, "day 3–7 → day 7–14", []);
        var plan = Today.Plan(PlayerProfile.Default, [], [pick], [], market, [new Holding(10, 200), new Holding(Ex, 20)], Div, Ex, 250);
        var a = Assert.Single(plan.Actions);
        Assert.Equal((ActionKind.Sell, 200.0, 50.0), (a.Kind, a.Qty, a.ValueDiv));
        Assert.Contains("→ Exalted at ≈ 0.25 Ex", a.Instruction);
        Assert.Equal(70, plan.WealthDiv, 6);
    }

    [Fact]
    public void Bases_use_the_everyday_currency_route_directly()
    {
        using var _ = Unit.Use("ex");
        var flat = Enumerable.Range(1, 6).ToDictionary(i => i, _ => new AssetPrior(0, 0, 0, 5, 1));
        var chaos = BaseLifecycle.Moves.First(m => m.InChaos && m.Group == "Rings" && m.FromPhase == 1);
        // Without the Divine's move only the PoE1 move in the everyday currency is left: unconverted.
        Assert.Equal(chaos.Median, BaseLifecycle.From("Rings", 1)[chaos.ToPhase].Median, 9);
        Assert.NotEmpty(BaseLifecycle.From("Rings", 1, null, flat));
    }

    /// <summary>Five leagues in which the item keeps its Divine price while the Exalted halves every phase: nothing to see in
    /// Divines, a steady doubling against holding Exalted.</summary>
    [Fact]
    public void Backtest_in_exalted_judges_against_holding_exalted()
    {
        static IReadOnlyList<PhaseValue> Item(double div, double exGrow) =>
            Lifecycle.Phases.Select(p => new PhaseValue(p.Index, div, div * 100 * Math.Pow(exGrow, p.Index), 1000 * 24 * 7, 24 * 7)).ToList();
        static IReadOnlyList<PhaseValue> Exalted() =>
            Lifecycle.Phases.Select(p => new PhaseValue(p.Index, 0.01 / Math.Pow(2, p.Index), 1, 1000 * 24 * 7, 24 * 7)).ToList();
        var leagues = Enumerable.Range(1, 5).Select(i => (i, (IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>>)new Dictionary<int, IReadOnlyList<PhaseValue>>
            { [Div] = Item(1, 2), [Ex] = Exalted(), [Chaos] = Item(0.1, 2), [10] = Item(0.5, 2) })).ToList();
        var names = new Dictionary<int, string> { [Div] = "Divine", [Ex] = "Exalted", [Chaos] = "Chaos", [10] = "Thing" };

        var inDiv = Backtest.Run(leagues, names, (Div, Ex, Chaos));
        List<(int, IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>>)> exLeagues;
        using (Unit.Use("ex")) exLeagues = Backtest.InUnit(leagues);
        var inEx = Backtest.Run(exLeagues, names, (Ex, Div, Chaos));

        Assert.All(inDiv.Predictions.Where(p => p.ItemId == 10), p => Assert.Equal(0, p.Actual, 9));
        Assert.DoesNotContain(inDiv.Picks, p => p.ItemId == 10);
        Assert.All(inEx.Predictions.Where(p => p.ItemId == 10 && p.From == 0 && p.To == 1), p => Assert.Equal((1.0, 1.0), (Math.Round(p.Predicted, 9), Math.Round(p.Actual, 9))));
        Assert.Contains(inEx.Picks, p => p.ItemId == 10 && p.Side == AdviceSide.Buy && p.Hit);
        Assert.All(inEx.Predictions.Where(p => p.ItemId == Ex), p => Assert.Equal(0, p.Actual, 9)); // the yardstick never moves
        Assert.Contains(inEx.Holds, h => h.Switched && h.ItemId != Ex && h.Net > 0);
    }

    [Fact]
    public void Long_term_in_exalted_swaps_the_yardstick_and_converts_volume()
    {
        // Flat in Div; Ex per Div doubles over the period.
        var days = Enumerable.Range(0, 101).Select(i => new DailyObs(i * LongTerm.Day, 2, 2 * 100 * Math.Pow(2, i / 100.0), 5, 3)).ToList();
        List<DailyObs> ex;
        using (Unit.Use("ex")) ex = LongTerm.InUnit(days);
        Assert.Equal(300, ex[0].VolDiv, 6);
        Assert.Equal((200.0, 2.0), (ex[0].Div, ex[0].Ex));
        var (d, e) = (LongTerm.Hold(days, 30)!.Value, LongTerm.Hold(ex, 30)!.Value);
        Assert.Equal(0, d.MedianDiv, 9);
        Assert.Equal(d.MedianEx, e.MedianDiv, 9);
        Assert.Equal(Math.Pow(2, 0.3) - 1, e.MedianDiv, 9);
    }

    [Fact]
    public void Telegram_counts_in_the_account_unit()
    {
        var h = new Ledger.App.Api.HoldingsDto([new(1, "Orb of Transmutation", "Currency", 200, 0.25, 50, 0)], 50, 0.2, 0);
        using var _ = Unit.Use("ex");
        var text = Ledger.App.Telegram.BotText.Holdings(h);
        Assert.Contains("≈ 50 Ex (0.2 Div)", text);
        Assert.Contains("× 200 ≈ 50 Ex", text);
    }
}

/// <summary>The Chaos view: the anchors rotate into (Chaos, Ex, Div) and every rule runs unchanged.</summary>
public class ChaosUnitTests
{
    private const int Div = 1, Ex = 2, Chaos = 4;

    [Fact]
    public void Roles_rotate_the_three_anchors()
    {
        Assert.Equal((1, 2, 4), Unit.Roles(Div, Ex, Chaos));
        using (Unit.Use("ex")) Assert.Equal((2, 1, 4), Unit.Roles(Div, Ex, Chaos));
        using (Unit.Use("chaos")) Assert.Equal((4, 2, 1), Unit.Roles(Div, Ex, Chaos));
        using (Unit.Use("chaos"))
            Assert.Equal(new PhaseValue(0, 30, 300, 5, 48, null, 1), new PhaseValue(0, 1, 300, 5, 48, null, 30).InUnit());
    }

    [Fact]
    public void Moves_carry_their_own_chaos_statistics()
    {
        // Flat in Div, the Chaos price of the item halves in one league and doubles in the other.
        static IReadOnlyList<PhaseValue> L(double chaosB) => [new(0, 1, 100, 1, 48, null, 10), new(1, 1, 100, 1, 48, null, chaosB)];
        var m = Lifecycle.Moves([L(5), L(20), L(20)]).Single();
        Assert.Equal((0.0, 1.0, -0.5, 1.0), (m.MedianDiv, m.MedianChaos, m.LoChaos, m.HiChaos));
        Assert.Equal(2 / 3.0, m.AgreeChaos, 9);
        // Values from before Chaos prices were stored carry no Chaos statistics.
        Assert.Equal(0, Lifecycle.Moves([[new(0, 1, 100, 1, 48), new(1, 2, 200, 1, 48)]]).Single().MedianChaos);
    }

    /// <summary>The item keeps its Divine price while Chaos per Divine doubles every phase: against holding Chaos it halves.</summary>
    [Fact]
    public void Backtest_in_chaos_judges_against_holding_chaos()
    {
        static IReadOnlyList<PhaseValue> Item(double div) =>
            Lifecycle.Phases.Select(p => new PhaseValue(p.Index, div, div * 100, 1000 * 24 * 7, 24 * 7, null, div * 10 * Math.Pow(2, p.Index))).ToList();
        static IReadOnlyList<PhaseValue> ChaosOrb() =>
            Lifecycle.Phases.Select(p => new PhaseValue(p.Index, 0.1 / Math.Pow(2, p.Index), 10 / Math.Pow(2, p.Index), 1000 * 24 * 7, 24 * 7, null, 1)).ToList();
        var leagues = Enumerable.Range(1, 5).Select(i => (i, (IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>>)new Dictionary<int, IReadOnlyList<PhaseValue>>
            { [Div] = Item(1), [Ex] = Item(0.01), [Chaos] = ChaosOrb(), [10] = Item(0.5) })).ToList();
        var names = new Dictionary<int, string> { [Div] = "Divine", [Ex] = "Exalted", [Chaos] = "Chaos", [10] = "Thing" };

        using var _ = Unit.Use("chaos");
        var run = Backtest.Run(Backtest.InUnit(leagues), names, Unit.Roles(Div, Ex, Chaos));
        Assert.All(run.Predictions.Where(p => p.ItemId == 10 && p.From == 0 && p.To == 1), p => Assert.Equal(1.0, Math.Round(p.Actual, 9)));
        Assert.All(run.Predictions.Where(p => p.ItemId == Chaos), p => Assert.Equal(0, p.Actual, 9)); // the yardstick never moves
    }

    [Fact]
    public void Long_term_in_chaos_rotates_and_converts_volume()
    {
        var days = Enumerable.Range(0, 101).Select(i => new DailyObs(i * LongTerm.Day, 2, 200, 2 * 10 * Math.Pow(2, i / 100.0), 3)).ToList();
        List<DailyObs> chaos;
        using (Unit.Use("chaos")) chaos = LongTerm.InUnit(days);
        Assert.Equal((20.0, 200.0, 2.0, 30.0), (chaos[0].Div, chaos[0].Ex, chaos[0].Chaos, chaos[0].VolDiv));
        Assert.Equal(Math.Pow(2, 0.3) - 1, LongTerm.Hold(chaos, 30)!.Value.MedianDiv, 9);
    }

    [Fact]
    public void Chaos_is_the_currency_you_count_in_not_a_store()
    {
        using var _ = Unit.Use("chaos");
        var input = new DecideInput(1, 2, -0.3, 1, 250, "c:4", null, ChaosPerDiv: 10);
        var d = Decide.One(new Asset("c:4", AssetKind.Currency, Chaos, "Chaos Orb", "Currency", 1, true, true, null, false, new Dictionary<int, AssetPrior>()), input);
        Assert.Equal(Decision.SellNow, d.Decision);
        Assert.Contains("Chaos Orbs usually lose 30%", d.Reason);
    }

    [Fact]
    public void Today_counts_wealth_in_chaos()
    {
        using var _ = Unit.Use("chaos");
        var market = new Dictionary<int, MarketQuote> { [Div] = new(Div, "Divine Orb", 10, 1e6), [Ex] = new(Ex, "Exalted Orb", 0.04, 1e6) };
        var plan = Today.Plan(PlayerProfile.Default, [], [], [], market, [new Holding(Chaos, 3), new Holding(Div, 1), new Holding(Ex, 50)], Div, Ex, 250, null, Chaos);
        Assert.Equal(3 + 10 + 50 * 0.04, plan.WealthDiv, 6);
    }
}

public class NinjaImageTests
{
    [Theory]
    [InlineData("https://assets.poe.ninja/poe2/items/a.webp", "https://assets.poe.ninja/poe2/items/a.webp")]
    [InlineData("/gen/image/x.png", "https://web.poecdn.com/gen/image/x.png")]
    public void Full_urls_are_kept_and_paths_get_the_cdn(string image, string url) =>
        Assert.Equal(url, Ledger.Ingest.Ninja.NinjaNameMapper.ImageUrl(image));
}
