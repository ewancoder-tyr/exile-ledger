using Ledger.Core.Analytics;

namespace Ledger.Tests;

public class DecideTests
{
    // Day 3–7 (phase 1) to day 14–30 (phase 3); Divines lose 20% of purchasing power over the span.
    private static readonly DecideInput Input = new(1, 3, -0.2, 0.1, 100, "c:1", null);

    private static Asset A(string key, double? price, Dictionary<int, AssetPrior>? moves = null, bool liquid = true, AssetKind kind = AssetKind.Unique,
        string? suspect = null, bool stale = false) =>
        new(key, kind, null, key, "g", price, liquid, false, suspect, stale, moves ?? []);

    private static AssetPrior P(double median, double lo, double hi, int n = 5, double agree = 1) => new(median, lo, hi, n, agree);

    [Fact]
    public void Divine_is_the_store_and_carries_its_own_inflation()
    {
        var d = Decide.One(new Asset("c:1", AssetKind.Currency, 1, "Divine Orb", "Currency", 1, true, true, null, false, new Dictionary<int, AssetPrior>()), Input);
        Assert.Equal(Decision.Store, d.Decision);
        Assert.Equal(-0.2, d.VsBasket!.Value, 6);
        Assert.Contains("lose 20%", d.Reason);
    }

    [Fact]
    public void Chase_unique_that_crashes_is_sell_now_and_loses_purchasing_power()
    {
        // Mageblood-like: −75% in Divines by day 14–30 in every league.
        var d = Decide.One(A("u:mb", 500, new() { [3] = P(-0.75, -0.8, -0.5) }), Input);
        Assert.Equal(Decision.SellNow, d.Decision);
        Assert.Equal(0.25 * 0.8 - 1, d.VsBasket!.Value, 6);
    }

    [Fact]
    public void Rise_in_every_league_is_a_buy_only_when_liquid_and_not_patched()
    {
        var moves = new Dictionary<int, AssetPrior> { [2] = P(0.3, 0.1, 0.6), [3] = P(0.6, 0.2, 1.5) };
        var buy = Decide.One(A("c:9", 2, moves, kind: AssetKind.Currency), Input);
        Assert.Equal(Decision.Buy, buy.Decision);
        Assert.Equal(3, buy.SellPhase);
        Assert.Equal(Decision.SellLater, Decide.One(A("c:9", 2, moves, liquid: false), Input).Decision);
        Assert.Equal(Decision.SellLater, Decide.One(A("c:9", 2, moves, stale: true), Input).Decision);
    }

    [Fact]
    public void Rise_that_peaks_before_the_horizon_says_when_to_sell()
    {
        var moves = new Dictionary<int, AssetPrior> { [2] = P(0.5, 0.2, 0.9), [3] = P(-0.1, -0.4, 0.2, agree: 0.6) };
        var d = Decide.One(A("u:x", 3, moves), Input);
        Assert.Equal(Decision.SellLater, d.Decision);
        Assert.Equal(2, d.SellPhase);
        Assert.Contains("day 7–14", d.Reason);
    }

    [Fact]
    public void Below_the_bar_is_vendor_unless_it_clearly_rises()
    {
        Assert.Equal(Decision.Vendor, Decide.One(A("u:junk", 0.02), Input).Decision);
        var rising = Decide.One(A("c:5", 0.02, new() { [3] = P(1.0, 0.3, 2) }, kind: AssetKind.Currency), Input);
        Assert.Equal(Decision.Buy, rising.Decision);
    }

    [Fact]
    public void Split_leagues_or_no_history_is_sell_when_convenient()
    {
        Assert.Equal(Decision.Sell, Decide.One(A("u:a", 2, new() { [3] = P(-0.3, -0.6, 0.5, agree: 0.5) }), Input).Decision);
        Assert.Equal(Decision.Sell, Decide.One(A("u:b", 2), Input).Decision);
        Assert.Equal(Decision.Sell, Decide.One(A("u:c", 2, new() { [3] = P(-0.5, -0.6, -0.4, n: 2) }), Input).Decision); // too few leagues
    }

    [Fact]
    public void Untrusted_price_or_fixed_verdict_is_respected()
    {
        Assert.Equal(Decision.Check, Decide.One(A("u:s", 900, suspect: "only 2 listings"), Input).Decision);
        var b = new Asset("b:Ring", AssetKind.Base, null, "Ring", "Rings", null, false, false, null, false, new Dictionary<int, AssetPrior>(),
            (Decision.Check, "ilvl 82: crafters want it"));
        Assert.Equal(Decision.Check, Decide.One(b, Input).Decision);
    }

    [Fact]
    public void Ex_falling_against_divines_says_convert()
    {
        var ex = new Asset("c:2", AssetKind.Currency, 2, "Exalted Orb", "Currency", 0.01, true, true, null, false,
            new Dictionary<int, AssetPrior> { [3] = P(-0.6, -0.8, -0.3) });
        var d = Decide.One(ex, Input); // 1 Ex each is below the sell bar: still convert, in bulk

        Assert.Equal(Decision.SellNow, d.Decision);
        Assert.Contains("Convert", d.Reason);
    }

    [Fact]
    public void Run_orders_by_verdict_then_purchasing_power()
    {
        var list = Decide.Run([A("u:mb", 500, new() { [3] = P(-0.75, -0.8, -0.5) }), A("c:9", 2, new() { [3] = P(0.6, 0.2, 1.5) })], Input);
        Assert.Equal(["c:9", "u:mb"], list.Select(d => d.Asset.Key));
    }

    [Fact]
    public void Cheap_falling_currency_is_converted_in_bulk_not_vendored()
    {
        var d = Decide.One(A("c:7", 0.02, new() { [3] = P(-0.5, -0.7, -0.2) }, kind: AssetKind.Currency), Input);
        Assert.Equal(Decision.SellNow, d.Decision);
        Assert.Contains("in bulk", d.Reason);
        Assert.Equal(Decision.Vendor, Decide.One(A("u:j", 0.02, new() { [3] = P(-0.5, -0.7, -0.2) }), Input).Decision);
    }

    [Fact]
    public void Thresholds_can_be_moved_down_to_zero()
    {
        // Two leagues, a +8% median: not enough history or move by default, a buy once the bars are lowered.
        var moves = new Dictionary<int, AssetPrior> { [3] = P(0.13, 0.06, 0.2, n: 2) };
        Assert.Equal(Decision.Sell, Decide.One(A("c:9", 2, moves, kind: AssetKind.Currency), Input).Decision);
        var loose = Input with { Rules = new DecideRules(1, 0, 0, 0) };
        Assert.Equal(Decision.Buy, Decide.One(A("c:9", 2, moves, kind: AssetKind.Currency), loose).Decision);
        // No sell bar: nothing is vendored for being cheap.
        Assert.Equal(Decision.Vendor, Decide.One(A("u:junk", 0.02), Input).Decision);
        Assert.Equal(Decision.Sell, Decide.One(A("u:junk", 0.02), Input with { MinSellDiv = 0 }).Decision);
        Assert.Equal(1, new DecideRules(0, -1, -1, 5).Clamp().MinLeagues);
    }

    [Fact]
    public void A_wanted_base_gets_a_timing_verdict_from_its_class_history()
    {
        Asset B(Dictionary<int, AssetPrior> moves) =>
            new("b:ring|82", AssetKind.Base, null, "Ring", "Rings", null, false, false, null, false, moves, (Decision.Sell, "Crafters buy it."));
        Assert.Equal(Decision.SellNow, Decide.One(B(new() { [3] = P(-0.3, -0.5, -0.1) }), Input).Decision);
        var hold = Decide.One(B(new() { [3] = P(0.5, 0.1, 0.9) }), Input);
        Assert.Equal(Decision.SellLater, hold.Decision);
        Assert.NotEqual(Decision.Buy, hold.Decision);
        var split = Decide.One(B(new() { [3] = P(0.3, -0.5, 0.9, agree: 0.57) }), Input);
        Assert.Equal(Decision.Sell, split.Decision);
        Assert.Contains("Not an investment", split.Reason);
        Assert.Equal(Decision.Sell, Decide.One(B([]), Input).Decision);
        // A vendor verdict from the table stays a vendor verdict.
        var junk = new Asset("b:x|", AssetKind.Base, null, "x", "Rings", null, false, false, null, false,
            new Dictionary<int, AssetPrior> { [3] = P(0.5, 0.1, 0.9) }, (Decision.Vendor, "no"));
        Assert.Equal(Decision.Vendor, Decide.One(junk, Input).Decision);
    }

    [Fact]
    public void Base_history_covers_every_class_from_every_phase()
    {
        Assert.Equal("One-hand weapons", BaseLifecycle.GroupOf("Spears"));
        Assert.Equal("All bases", BaseLifecycle.GroupOf("Charms"));
        foreach (var c in NonUnique.Bases.Select(b => b.ItemClass).Distinct())
            Assert.NotEmpty(BaseLifecycle.From(c, 0));
        Assert.All(BaseLifecycle.Moves, m => Assert.True(m.ToPhase > m.FromPhase && m.N >= 2 && m.Lo <= m.Median && m.Median <= m.Hi));
    }

    [Fact]
    public void Base_estimates_count_only_where_both_routes_agree()
    {
        // Same direction: the milder one. Opposite: no clear edge.
        Assert.Equal(-0.3, BaseLifecycle.Both(P(-0.3, -0.5, 0), P(-0.5, -0.7, -0.2)).Median, 6);
        var split = BaseLifecycle.Both(P(0.6, 0.1, 1), P(-0.6, -0.8, -0.2));
        Assert.Equal(0, split.Median);
        Assert.Equal(0.5, split.Agree);
        // +30% in Chaos while Exalted halves against Divines: −35% in Divines, led by the Exalted's agreement.
        var via = BaseLifecycle.ViaExalted(new BaseMove(true, "Rings", 0, 2, 0.3, 0.1, 0.5, 7, 0.86), P(-0.5, -0.7, -0.2, agree: 1));
        Assert.Equal(-0.35, via.Median, 6);
        Assert.Equal(1, via.Agree);
        Assert.Equal(5, via.N);
    }
}
