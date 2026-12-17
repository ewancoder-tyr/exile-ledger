using Ledger.Core.Analytics;

namespace Ledger.Tests;

public class PricingTests
{
    private static readonly AnchorIds A = new(Divine: 1, Exalted: 2, Chaos: 3);

    private static PairObs Obs(int item, int quote, long vi, long vq) => new(item, quote, vi, vq, 100, 100, 1, vq / Math.Max(1, vi), 1, vq / Math.Max(1, vi));

    [Fact]
    public void Anchor_rates_come_from_direct_pairs()
    {
        var r = Pricer.Rates([Obs(1, 2, 10, 4000), Obs(3, 2, 100, 3000)], A, AnchorRates.Unknown);
        Assert.Equal(400, r.DivEx!.Value, 6);
        Assert.Equal(30, r.ChaosEx!.Value, 6);
        Assert.Equal(400.0 / 30, r.ChaosDiv!.Value, 6);
    }

    [Fact]
    public void Missing_div_ex_is_derived_through_chaos_then_carried_forward()
    {
        var viaChaos = Pricer.Rates([Obs(1, 3, 10, 130), Obs(3, 2, 100, 3000)], A, AnchorRates.Unknown);
        Assert.Equal(13 * 30, viaChaos.DivEx!.Value, 6);

        var carried = Pricer.Rates([], A, viaChaos);
        Assert.Equal(viaChaos.DivEx!.Value, carried.DivEx!.Value, 6);
        Assert.Equal(viaChaos.ChaosEx!.Value, carried.ChaosEx!.Value, 6);
        Assert.False(carried.DivExObserved);
    }

    [Fact]
    public void The_liquid_side_of_the_triangle_sets_the_anchor_rates()
    {
        // Standard, 2026-12-08 17:00: 82 Div sold for Ex at a wild 2457 average, 6,671 Div for Chaos at 5.8,
        // and Chaos|Ex at ~205 (poe.ninja: 1206 Ex and 6.3 Chaos per Div).
        var r = Pricer.Rates([Obs(1, 2, 82, 201439), Obs(1, 3, 6671, 38725), Obs(3, 2, 40000, 8_200_000)], A, AnchorRates.Unknown);
        Assert.InRange(r.DivEx!.Value, 1150, 1300);
        Assert.InRange(r.ChaosDiv!.Value, 5.7, 6.0);
    }

    [Fact]
    public void One_pair_plus_the_previous_hour_gives_both_rates()
    {
        var prev = new AnchorRates(400, 30, true, true);
        var r = Pricer.Rates([Obs(1, 2, 100, 44000)], A, prev);
        Assert.InRange(r.DivEx!.Value, 425, 440); // 100 Div traded against a 25-Div prior: mostly this hour
        Assert.Equal(30, r.ChaosEx!.Value, 6);
    }

    [Fact]
    public void A_ghost_market_cannot_jerk_the_rate()
    {
        // Permanent Hardcore: 3 Div sold at 100 Ex when the rate was ~500.
        var r = Pricer.Rates([Obs(1, 2, 3, 300)], A, new AnchorRates(500, 50, true, true));
        Assert.InRange(r.DivEx!.Value, 420, 500);
    }

    [Fact]
    public void Item_price_aggregates_value_across_anchor_pairs()
    {
        // Item 10: 10 units for 1000 Ex (100 Ex each), and 10 units for 3 Div (=1200 Ex, 120 Ex each).
        var obs = new[] { Obs(1, 2, 10, 4000), Obs(3, 2, 100, 3000), Obs(10, 2, 10, 1000), Obs(10, 1, 10, 3) };
        var p = Pricer.PriceHour(obs, A, AnchorRates.Unknown).Prices.Single(x => x.Item == 10);
        Assert.Equal((1000 + 1200) / 20.0, p.PriceEx, 9);
        Assert.Equal(p.PriceEx / 400, p.PriceDiv, 12);
        Assert.Equal(1, p.ViaId); // the Div pair carried more value
        Assert.Equal(2, p.NPairs);
    }

    [Fact]
    public void A_pair_far_off_the_hours_consensus_is_dropped()
    {
        // Real case (Rune Enhance, Forbidden Rites 2026-12-02 18:00): 6 units for 3 Chaos (~17 Ex each), but
        // 4 units for 28 Div (~2800 Ex each). Value weighting would price it at ~1800 Ex; the Div fill is dropped.
        var obs = new[] { Obs(1, 2, 10, 4000), Obs(3, 2, 100, 3300), Obs(10, 3, 6, 3), Obs(10, 1, 4, 28) };
        var p = Pricer.PriceHour(obs, A, AnchorRates.Unknown).Prices.Single(x => x.Item == 10);
        Assert.Equal(3 * 33 / 6.0, p.PriceEx, 9);
        Assert.Equal(1, p.NPairs);
        Assert.Equal(3, p.ViaId);
    }

    [Fact]
    public void Untraded_items_and_non_anchor_pairs_are_not_priced()
    {
        var obs = new[] { Obs(1, 2, 10, 4000), Obs(3, 2, 100, 3000), Obs(10, 2, 0, 0), Obs(11, 12, 5, 5) };
        var prices = Pricer.PriceHour(obs, A, AnchorRates.Unknown).Prices;
        Assert.DoesNotContain(prices, p => p.Item is 10 or 11 or 12);
        Assert.Contains(prices, p => p.Item == 1 && Math.Abs(p.PriceEx - 400) < 1e-6);
    }
}

public class IndicatorTests
{
    private const long H = 3600;

    private static List<SeriesObs> Series(int hours, Func<int, double> price) =>
        Enumerable.Range(0, hours).Select(i => new SeriesObs(i * H, price(i), price(i) * 400, 10, 100, 50, 0.5)).ToList();

    [Fact]
    public void Constant_series_has_zero_change_and_neutral_rsi()
    {
        var s = Indicators.Compute(Series(200, _ => 2.0), 0);
        var last = s[^1];
        Assert.Equal(0, last.Chg24h!.Value, 12);
        Assert.Equal(0, last.Chg7d!.Value, 12);
        Assert.Equal(50, last.Rsi14);
        Assert.Null(last.ZValue); // zero dispersion
        Assert.Equal(24, last.HoursTraded24h);
    }

    [Fact]
    public void Doubling_over_a_day_shows_in_24h_change_without_look_ahead()
    {
        var s = Series(100, i => i < 50 ? 1.0 : 2.0);
        var stats = Indicators.Compute(s, 0);
        // Before the jump, nothing about the future leaks in.
        Assert.All(stats.Where(x => x.Hour < 50 * H), x => Assert.Equal(1.0, x.PriceDiv));
        var day = stats.Single(x => x.Hour == 60 * H); // lag lands on hour 36, before the jump
        Assert.Equal(1.0, day.Chg24h!.Value, 9);
    }

    [Fact]
    public void Changes_are_null_when_the_lagged_value_is_too_stale()
    {
        var s = new List<SeriesObs> { new(0, 1, 400, 1, 1, 1, 1), new(100 * H, 2, 800, 1, 1, 1, 1) };
        var last = Indicators.Compute(s, 0)[^1];
        Assert.Null(last.Chg24h);
        Assert.Null(last.Chg1h);
    }

    [Fact]
    public void Weighted_median_follows_volume()
    {
        var s = new List<SeriesObs> { new(0, 1, 0, 1, 1, 0, 0), new(H, 5, 0, 100, 1, 0, 0), new(2 * H, 9, 0, 1, 1000, 0, 0) };
        Assert.Equal(5, Indicators.WeightedMedian(s, 0, 2, o => o.PriceDiv));
    }
}

public class CandleAndEnvelopeTests
{
    [Fact]
    public void Daily_candle_uses_first_last_and_extreme_hourly_vwaps()
    {
        var day = 86400L * 10;
        var obs = new[] { 3.0, 5.0, 1.0, 4.0 }.Select((p, i) => new PriceObs(day + i * 3600, p, p, p, 1, p, i)).ToList();
        var c = Assert.Single(Candles.Build(obs, "1d"));
        Assert.Equal(new Ohlc(3, 5, 1, 4), c.Div);
        Assert.Equal(4, c.VolItem);
        Assert.Equal(3, c.Stock);
        Assert.Equal(day, c.Ts);
    }

    [Fact]
    public void Envelope_reports_median_and_range_per_age()
    {
        var a = new SortedDictionary<int, double> { [0] = 10, [6] = 20 };
        var b = new SortedDictionary<int, double> { [0] = 30, [6] = 40 };
        var c = new SortedDictionary<int, double> { [0] = 20 };
        var env = Envelope.Build([a, b, c], 6);
        Assert.Equal(new EnvelopePoint(0, 20, 10, 30, 3), env[0]);
        // c has no value near age 6 beyond the tolerance? It does (age 0 within 12h), so 3 leagues.
        Assert.Equal(3, env[1].N);
        Assert.Equal(40, env[1].Hi);
    }
}

public class LifecycleTests
{
    private static List<(double, double, double, double, double, double)> League(Func<double, double> priceByDay, int days = 150) =>
        Enumerable.Range(0, days * 24).Select(h => ((double)h, priceByDay(h / 24.0), priceByDay(h / 24.0) * 300, 30.0, 300.0, priceByDay(h / 24.0) * 30)).ToList();

    [Fact]
    public void Early_spike_then_decay_shows_peak_in_first_phase_and_negative_later_moves()
    {
        var leagues = new[]
        {
            Lifecycle.PhaseValues(League(d => d < 3 ? 10 : d < 14 ? 5 : 2)),
            Lifecycle.PhaseValues(League(d => d < 3 ? 12 : d < 14 ? 6 : 3)),
            Lifecycle.PhaseValues(League(d => d < 3 ? 8 : d < 14 ? 6 : 1)),
        };
        var agg = Lifecycle.Aggregate(leagues);
        Assert.Equal(0, agg.MaxBy(a => a.MedianIndex).Phase);
        var move = Lifecycle.Moves(leagues).Single(m => m.FromPhase == 0 && m.ToPhase == 4);
        Assert.True(move.MedianDiv < -0.6);
        Assert.Equal(1.0, move.Agree);
        Assert.Equal(3, move.N);
    }

    [Fact]
    public void Phases_without_enough_trading_are_skipped()
    {
        var sparse = new List<(double, double, double, double, double, double)> { (1, 1, 1, 1, 1, 1), (2, 1, 1, 1, 1, 1) };
        Assert.Empty(Lifecycle.PhaseValues(sparse));
    }

    [Fact]
    public void Phase_of_day()
    {
        Assert.Equal(0, Lifecycle.PhaseOf(0).Index);
        Assert.Equal(2, Lifecycle.PhaseOf(7).Index);
        Assert.Equal(6, Lifecycle.PhaseOf(400).Index);
    }
}

public class LongTermTests
{
    private const long D = 86400;

    private static List<DailyObs> Daily(int days, Func<int, double> div) =>
        Enumerable.Range(0, days).Select(i => new DailyObs(i * D, div(i), div(i) * 300, div(i) * 10, 5)).ToList();

    [Fact]
    public void Steady_decline_has_negative_median_low_hit_rate_and_drawdown()
    {
        var s = Daily(400, i => 100 * Math.Pow(0.995, i));
        var h = LongTerm.Hold(s, 90)!.Value;
        Assert.Equal(Math.Pow(0.995, 90) - 1, h.MedianDiv, 6);
        Assert.Equal(0, h.HitDiv);
        Assert.InRange(h.EffectiveN, 3, 5);
        var sum = LongTerm.Summary(s);
        Assert.True(sum.MaxDrawdown > 0.8);
        Assert.True(sum.CagrDiv < -0.8);
    }

    [Fact]
    public void Horizon_longer_than_history_gives_no_stats()
    {
        Assert.Null(LongTerm.Hold(Daily(100, _ => 1), 365));
    }

    [Fact]
    public void League_end_effect_measures_the_drop_around_the_event()
    {
        var s = Daily(200, i => i < 100 ? 10 : 6);
        var e = LongTerm.AroundEvents(s, "league_end", [100 * D])!.Value;
        Assert.Equal(-0.4, e.MedianDiv, 9);
        Assert.Equal(1, e.Events);
    }
}
