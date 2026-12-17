namespace Ledger.Core.Analytics;

/// <summary>How a held-out league is predicted: from all other past leagues (<see cref="LeaveOneOut"/>), or only from
/// leagues that started before it (<see cref="Forward"/>, what we would really have known; fewer samples).</summary>
public enum BacktestMode { LeaveOneOut, Forward }

/// <summary>One prediction checked against the held-out league: the prior's median move from phase
/// <see cref="From"/> to <see cref="To"/> (and the other leagues' min..max), and what the item actually did. Moves are
/// fractions in Divines (0.5 = +50%).</summary>
public sealed record BacktestPrediction(BacktestMode Mode, int League, int ItemId, int From, int To,
    double Predicted, double Lo, double Hi, int N, double Agree, double Actual)
{
    /// <summary>Actual over predicted, as a fraction: 0 = exactly as predicted, +0.3 = ended 30% above the prediction.</summary>
    public double Error => (1 + Actual) / (1 + Predicted) - 1;
    public bool InRange => Actual >= Lo - 1e-9 && Actual <= Hi + 1e-9;
    public bool DirectionRight => Math.Sign(Actual) == Math.Sign(Predicted);
    /// <summary>The prior was strong enough that the advice would act on it.</summary>
    public bool Confident => N >= Advice.MinLeagues && Agree >= Advice.MinAgree && Math.Abs(Predicted) >= Advice.MinMove;
}

/// <summary>A launch-mode advice pick (exactly <see cref="Advice.Rank"/> on the other leagues' priors) and its outcome,
/// buying and selling at the phases' typical prices. <see cref="Gain"/>, as a share of the money involved: for a buy,
/// the Divine profit after buying and selling costs; for a sell, how much better off you are than if you had kept the
/// item (−actual − selling cost; negative when it rose after you sold). Exalted/Chaos verdicts the same by side.</summary>
public sealed record BacktestPick(BacktestMode Mode, int League, int ItemId, int From, int To, string Kind, AdviceSide Side,
    double Expected, double Actual, double Gain)
{
    public bool Hit => Side == AdviceSide.Buy ? Actual > 0 : Actual < 0;
}

/// <summary>The "where to hold" pick for a held-out league and what it did against simply holding Divines.</summary>
/// <param name="Switched">The pick was something other than Divines (only these can win or lose against them).</param>
public sealed record BacktestHold(BacktestMode Mode, int League, int From, int To, int ItemId, double VsDiv, double Net, bool Switched);

/// <summary>Summary of one (mode, span); null where the group is empty. Error percentiles are of
/// <see cref="BacktestPrediction.Error"/>: actual ÷ predicted − 1.</summary>
/// <param name="DirectionHit">Share of predictions whose sign (up/down vs Divines) was right.</param>
/// <param name="Confident">Predictions strong enough for the advice to act on; <paramref name="ConfidentHit"/> their sign hit rate.</param>
/// <param name="Coverage">Share of outcomes inside the other leagues' min..max.</param>
/// <param name="MedianAbsError">Typical miss as a factor: 0.4 = typically 1.4× off, either way.</param>
/// <param name="HoldSwitches">Hold verdicts that said "switch out of Divines"; <paramref name="HoldSwitchWins"/> of them beat Divines after costs.</param>
public sealed record BacktestStats(
    int Predictions, int Leagues, double? DirectionHit, int Confident, double? ConfidentHit, double? Coverage,
    double? ErrP10, double? ErrP25, double? ErrMedian, double? ErrP75, double? ErrP90, double? MedianAbsError,
    int Picks, double? PickHit, double? PickMedianGain, double? PickWorstGain, double? PickBestGain,
    int Sells, double? SellHit, double? SellMedianSaved, int CurrencyCalls, double? CurrencyHit,
    int Holds, int HoldSwitches, int HoldSwitchWins, double? HoldSwitchMedianNet);

public static class Backtest
{
    public const double MinVolDivPerDay = 10;
    public const int Top = 10;

    /// <param name="leagues">Past leagues in start order: league id → item id → phase values.</param>
    /// <param name="names">Item names (for the advice ranking; any item not listed is still predicted).</param>
    /// <param name="anchors">Divine, Exalted, Chaos ids (null for uniques: then no picks or holds are made).</param>
    public static (List<BacktestPrediction> Predictions, List<BacktestPick> Picks, List<BacktestHold> Holds) Run(
        IReadOnlyList<(int Id, IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>> Items)> leagues,
        IReadOnlyDictionary<int, string> names, (int Divine, int Exalted, int Chaos)? anchors)
    {
        var predictions = new List<BacktestPrediction>();
        var picks = new List<BacktestPick>();
        var holds = new List<BacktestHold>();
        foreach (var mode in Enum.GetValues<BacktestMode>())
            for (var i = 0; i < leagues.Count; i++)
            {
                var held = leagues[i];
                var others = leagues.Where((_, j) => j != i && (mode == BacktestMode.LeaveOneOut || j < i)).ToList();
                if (others.Count < 2) continue;

                // Priors from the other leagues, every span at once.
                var priors = new Dictionary<int, Dictionary<(int, int), PhaseMove>>();
                foreach (var id in held.Items.Keys)
                {
                    var series = others.Where(o => o.Items.ContainsKey(id)).Select(o => o.Items[id]).ToList();
                    if (series.Count == 0) continue;
                    priors[id] = Lifecycle.Moves(series).ToDictionary(m => (m.FromPhase, m.ToPhase));
                }

                foreach (var (id, values) in held.Items)
                {
                    if (!priors.TryGetValue(id, out var byspan)) continue;
                    foreach (var ((f, t), m) in byspan)
                        if (Actual(values, f, t) is { } actual)
                            predictions.Add(new(mode, held.Id, id, f, t, m.MedianDiv, m.LoDiv, m.HiDiv, m.N, m.Agree, actual));
                }

                if (anchors is not { } a) continue;
                foreach (var from in Lifecycle.Phases)
                    foreach (var to in Lifecycle.Phases.Where(p => p.Index > from.Index))
                    {
                        picks.AddRange(Picks(mode, held, others, priors, names, a, from, to));
                        if (Hold(mode, held, others, a, from.Index, to.Index) is { } h) holds.Add(h);
                    }
            }
        return (predictions, picks, holds);
    }

    /// <summary>The same leagues with prices counted in the current <see cref="Unit"/>: the price columns rotate into its roles
    /// (<see cref="PhaseValue.InUnit"/>). Give <see cref="Run"/> the anchors in the same roles (<see cref="Unit.Roles"/>) and every
    /// move, pick and hold is then measured against holding the unit. Volumes stay in Divines, as the liquidity bars are.</summary>
    public static List<(int Id, IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>> Items)> InUnit(
        IEnumerable<(int Id, IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>> Items)> leagues) =>
        leagues.Select(l => (l.Id, (IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>>)l.Items.ToDictionary(x => x.Key,
            x => (IReadOnlyList<PhaseValue>)x.Value.Select(v => v.InUnit()).ToList()))).ToList();

    /// <summary>The held-out league's own move (fraction, in Div) between two phases, or null when either phase is
    /// missing or suspect.</summary>
    public static double? Actual(IReadOnlyList<PhaseValue> values, int from, int to)
    {
        var a = values.FirstOrDefault(v => v.Phase == from);
        var b = values.FirstOrDefault(v => v.Phase == to);
        if (a.PriceDiv <= 0 || b.PriceDiv <= 0 || a.HoursTraded <= 0 || b.HoursTraded <= 0 || a.Suspect is not null || b.Suspect is not null) return null;
        return b.PriceDiv / a.PriceDiv - 1;
    }

    private static IEnumerable<BacktestPick> Picks(BacktestMode mode, (int Id, IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>> Items) held,
        List<(int Id, IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>> Items)> others,
        Dictionary<int, Dictionary<(int, int), PhaseMove>> priors, IReadOnlyDictionary<int, string> names,
        (int Divine, int Exalted, int Chaos) a, Phase from, Phase to)
    {
        var inputs = new List<AdviceInput>();
        foreach (var (id, byspan) in priors)
        {
            if (id == a.Divine || !byspan.TryGetValue((from.Index, to.Index), out var m)) continue;
            // Launch-mode liquidity: the other leagues' typical traded value per day in the starting phase.
            var vols = others.Where(o => o.Items.ContainsKey(id))
                .Select(o => o.Items[id].FirstOrDefault(v => v.Phase == from.Index))
                .Where(v => v.HoursTraded > 0 && v.Suspect is null).Select(v => v.VolDiv / Math.Max(1, v.HoursTraded / 24.0)).ToList();
            var vol = vols.Count == 0 ? 0 : Indicators.Median(vols);
            inputs.Add(new AdviceInput(id, names.GetValueOrDefault(id, $"#{id}"), id == a.Exalted, id == a.Chaos, null, null, null, null, vol, 24,
                new SeasonalPrior(from.Label, to.Label, m.MedianDiv, m.LoDiv, m.HiDiv, m.N, m.Agree, m.Excluded), null));
        }
        var (buy, sell, currency) = Advice.Rank(inputs, MinVolDivPerDay, Top, liveMarket: false);
        foreach (var (p, kind) in buy.Select(p => (p, "buy")).Concat(sell.Select(p => (p, "sell"))).Concat(currency.Select(p => (p, "currency"))))
        {
            if (!held.Items.TryGetValue(p.ItemId, out var values) || Actual(values, from.Index, to.Index) is not { } actual) continue;
            var gain = p.Side == AdviceSide.Buy
                ? (1 + actual) * (1 - StoreOfValue.BuyCost) * (1 - StoreOfValue.SellCost) - 1
                : -actual - StoreOfValue.SellCost;
            yield return new BacktestPick(mode, held.Id, p.ItemId, from.Index, to.Index, kind, p.Side, p.ExpectedMedian, actual, gain);
        }
    }

    private static BacktestHold? Hold(BacktestMode mode, (int Id, IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>> Items) held,
        List<(int Id, IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>> Items)> others, (int Divine, int Exalted, int Chaos) a, int from, int to)
    {
        var cmp = StoreOfValue.Compare(others.Select(o => o.Items).ToList(), from, to, a.Divine, a.Exalted, a.Chaos);
        bool Liquid(int id)
        {
            if (id == a.Divine) return true;
            var vols = others.Where(o => o.Items.ContainsKey(id)).Select(o => o.Items[id].FirstOrDefault(v => v.Phase == from))
                .Where(v => v.HoursTraded > 0).Select(v => v.VolDiv / Math.Max(1, v.HoursTraded / 24.0)).ToList();
            return vols.Count > 0 && Indicators.Median(vols) >= 20;
        }
        var best = StoreOfValue.Best(cmp, Liquid, a.Divine);
        if (best is null) return null;
        if (best.ItemId == a.Divine) return new BacktestHold(mode, held.Id, from, to, a.Divine, 0, 0, false);
        if (!held.Items.TryGetValue(best.ItemId, out var values) || Actual(values, from, to) is not { } actual) return null;
        return new BacktestHold(mode, held.Id, from, to, best.ItemId, actual, (1 + actual) * (1 - StoreOfValue.SwitchCost) - 1, true);
    }

    public static BacktestStats Summarize(IReadOnlyList<BacktestPrediction> preds, IReadOnlyList<BacktestPick> picks, IReadOnlyList<BacktestHold> holds)
    {
        var errs = preds.Select(p => p.Error).Order().ToList();
        var confident = preds.Where(p => p.Confident).ToList();
        var buys = picks.Where(p => p.Kind == "buy").ToList();
        var sells = picks.Where(p => p.Kind == "sell").ToList();
        var calls = picks.Where(p => p.Kind == "currency").ToList();
        var gains = buys.Select(p => p.Gain).Order().ToList();
        var switches = holds.Where(h => h.Switched).ToList();
        double? Q(List<double> xs, double q) => xs.Count == 0 ? null : Quantile(xs, q);
        double? Share<T>(IReadOnlyCollection<T> xs, Func<T, bool> f) => xs.Count == 0 ? null : xs.Count(f) / (double)xs.Count;
        return new BacktestStats(
            preds.Count, preds.Select(p => p.League).Distinct().Count(),
            Share(preds, p => p.DirectionRight), confident.Count, Share(confident, p => p.DirectionRight), Share(preds, p => p.InRange),
            Q(errs, 0.10), Q(errs, 0.25), Q(errs, 0.5), Q(errs, 0.75), Q(errs, 0.90),
            preds.Count == 0 ? null : Math.Exp(Indicators.Median(preds.Select(p => Math.Abs(Math.Log(1 + p.Error))).ToList())) - 1,
            buys.Count, Share(buys, p => p.Hit), Q(gains, 0.5), gains.Count == 0 ? null : gains[0], gains.Count == 0 ? null : gains[^1],
            sells.Count, Share(sells, p => p.Hit), Q(sells.Select(p => p.Gain).Order().ToList(), 0.5), calls.Count, Share(calls, p => p.Hit),
            holds.Count, switches.Count, switches.Count(h => h.Net > 0),
            switches.Count == 0 ? null : Indicators.Median(switches.Select(h => h.Net).ToList()));
    }

    /// <summary>Linear-interpolated quantile of a sorted list.</summary>
    public static double Quantile(IReadOnlyList<double> sorted, double q)
    {
        if (sorted.Count == 1) return sorted[0];
        var pos = q * (sorted.Count - 1);
        var lo = (int)Math.Floor(pos);
        var hi = Math.Min(lo + 1, sorted.Count - 1);
        return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
    }
}
