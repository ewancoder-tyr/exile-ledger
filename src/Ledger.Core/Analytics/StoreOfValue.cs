namespace Ledger.Core.Analytics;

/// <summary>How holding one item did between two phases, measured four ways, across past leagues (medians).</summary>
/// <param name="VsDiv">Value change measured in Divines (0 for the Divine itself).</param>
/// <param name="VsBasket">Value change in purchasing power: against a volume-weighted basket of everything else traded.</param>
/// <param name="NetVsDiv">VsDiv after the cost of switching out of Divines and back (0 for the Divine).</param>
/// <param name="Agree">Share of leagues where the item did better than holding Divines (0 for the Divine).</param>
/// <param name="MovedSoFar">How far the item already is from its typical price of the current phase in the live league
/// (latest price against the phase-so-far median); null when unknown. VsDiv, Lo/Hi and Net are then what is left of
/// the usual move from here, not the whole move.</param>
public sealed record StoreRow(
    int ItemId, double VsDiv, double VsEx, double VsChaos, double VsBasket, double LoVsDiv, double HiVsDiv,
    double NetVsDiv, int N, double Agree, bool Anchor, double? MovedSoFar = null);

/// <summary>The comparison for one span (from the current phase to the horizon's phase).</summary>
/// <param name="BasketLeagues">Leagues with a usable basket; <paramref name="BasketItems"/> the median basket size.</param>
public sealed record StoreComparison(int FromPhase, int ToPhase, IReadOnlyList<StoreRow> Rows, int BasketLeagues, int BasketItems);

/// <summary>
/// Where to keep wealth: every advice number elsewhere is "against holding Divines". This puts the Divine, the
/// Exalted and the Chaos Orb on the same footing as everything else and measures all of them four ways:
/// in Divines, in Exalts, in Chaos and in purchasing power (a basket of everything else traded, weighted by volume,
/// no item over <see cref="MaxWeight"/>). Holding something only beats holding Divines when it gains more than the
/// cost of switching (<see cref="SwitchCost"/>, buy and later sell).
/// <para>Leagues are few (5–6): medians with min..max ranges, no fitting.</para>
/// </summary>
public static class StoreOfValue
{
    public const double BuyCost = 0.03;
    public const double SellCost = 0.015;
    /// <summary>Round trip: buy with Divines now, sell back to Divines at the horizon.</summary>
    public static double SwitchCost => 1 - (1 - BuyCost) * (1 - SellCost);
    public const double MaxWeight = 0.05;
    public const int MinBasketItems = 20;
    public const int MinLeagues = 3;
    /// <summary>An item counts in a league only if it traded in at least this share of the hours of both phases: a price
    /// from a handful of trades (endgame items in the first days) is not a price you could have bought at.</summary>
    public const double MinTradedShare = 0.75;

    private static double PhaseHours(int phase) =>
        Lifecycle.Phases[phase].ToDay is { } to ? (to - Lifecycle.Phases[phase].FromDay) * 24.0 : 24.0 * 30;

    /// <param name="leagues">Per past league: item id → its phase values (suspect values are skipped).</param>
    public static StoreComparison Compare(
        IReadOnlyList<IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>>> leagues, int from, int to,
        int divineId, int exaltedId, int chaosId)
    {
        var perItem = new Dictionary<int, List<(double div, double ex, double chaos, double basket)>>();
        var basketLeagues = 0;
        var basketSizes = new List<int>();
        foreach (var league in leagues)
        {
            // Clean log moves in Divines (and Exalts) of every item with usable values in both phases.
            var moves = new Dictionary<int, (double div, double ex, double vol)>();
            foreach (var (id, values) in league)
            {
                var a = values.FirstOrDefault(v => v.Phase == from);
                var b = values.FirstOrDefault(v => v.Phase == to);
                if (a.PriceDiv <= 0 || b.PriceDiv <= 0 || a.Suspect is not null || b.Suspect is not null) continue;
                if (id != divineId && (a.HoursTraded < MinTradedShare * PhaseHours(from) || b.HoursTraded < MinTradedShare * PhaseHours(to))) continue;
                var ex = a.PriceEx > 0 && b.PriceEx > 0 ? Math.Log(b.PriceEx / a.PriceEx) : double.NaN;
                moves[id] = (Math.Log(b.PriceDiv / a.PriceDiv), ex, Math.Min(a.VolDiv, b.VolDiv));
            }
            // The Divine is the numeraire: 0 in Divines; its move in Exalts is its own Ex price change.
            var divInEx = league.TryGetValue(divineId, out var dv) ? ExMove(dv, from, to) : double.NaN;
            moves[divineId] = (0, divInEx, 0);
            if (!moves.TryGetValue(chaosId, out var chaos)) continue; // every view needs the Chaos move
            var exInDiv = moves.TryGetValue(exaltedId, out var exm) ? exm.div : double.NaN;

            var basketItems = moves.Where(kv => kv.Key != divineId && kv.Key != exaltedId && kv.Key != chaosId && kv.Value.vol > 0).ToList();
            double? basket = null;
            if (basketItems.Count >= MinBasketItems)
            {
                var total = basketItems.Sum(kv => kv.Value.vol);
                var cap = MaxWeight * total;
                var w = basketItems.Select(kv => (kv.Value.div, weight: Math.Min(kv.Value.vol, cap))).ToList();
                basket = w.Sum(x => x.div * x.weight) / w.Sum(x => x.weight);
                basketLeagues++;
                basketSizes.Add(basketItems.Count);
            }
            foreach (var (id, m) in moves)
            {
                // In Exalts: the item's own Ex price when known, else via the Exalted's Div move.
                var inEx = !double.IsNaN(m.ex) ? m.ex : !double.IsNaN(exInDiv) ? m.div - exInDiv : double.NaN;
                if (!perItem.TryGetValue(id, out var list)) perItem[id] = list = [];
                list.Add((m.div, inEx, m.div - chaos.div, basket is { } bk ? m.div - bk : double.NaN));
            }
        }

        var rows = new List<StoreRow>();
        foreach (var (id, xs) in perItem)
        {
            var anchor = id == divineId || id == exaltedId || id == chaosId;
            if (xs.Count < MinLeagues && !anchor) continue;
            var div = Median(xs.Select(x => x.div));
            var vsDiv = Math.Exp(div) - 1;
            var net = id == divineId ? 0 : (1 + vsDiv) * (1 - SwitchCost) - 1;
            var basketVals = xs.Select(x => x.basket).Where(v => !double.IsNaN(v)).ToList();
            var agree = id == divineId ? 0 : xs.Count(x => x.div > 0) / (double)xs.Count;
            rows.Add(new StoreRow(id, vsDiv, Pct(xs.Select(x => x.ex)), Pct(xs.Select(x => x.chaos)), Pct(basketVals),
                Math.Exp(xs.Min(x => x.div)) - 1, Math.Exp(xs.Max(x => x.div)) - 1, net, xs.Count, agree, anchor));
        }
        rows.Sort((a, b) => b.VsBasket.CompareTo(a.VsBasket));
        return new StoreComparison(from, to, rows, basketLeagues, basketSizes.Count == 0 ? 0 : (int)Median(basketSizes.Select(x => (double)x)));
    }

    /// <summary>The best place for wealth meant to be held to the horizon: an item only when even its worst past league
    /// beat holding Divines after switching costs; otherwise the Divine.</summary>
    /// <param name="liquid">Items that can be bought and sold in size right now.</param>
    public static StoreRow? Best(StoreComparison c, Func<int, bool> liquid, int divineId, double minAgree = 0.6)
    {
        var div = c.Rows.FirstOrDefault(r => r.ItemId == divineId);
        // Conservative: rank by the worst past league after costs, and only when even that one beat holding Divines.
        var better = c.Rows.Where(r => r.ItemId != divineId && r.N >= MinLeagues && r.Agree >= minAgree && WorstNet(r) > 0 && liquid(r.ItemId))
            .MaxBy(WorstNet);
        return better ?? div;
    }

    /// <summary>The phase-so-far median needs at least this many traded hours in the live league to be trusted.</summary>
    public const int MinHoursSoFar = 6;

    /// <summary>
    /// The past-league moves run from one phase's typical price to the next one's. In a live league the item may
    /// already be well above (or below) its typical price for the current phase: then only part of the usual move is
    /// left. Expected end price = phase-so-far median × (1 + move), so what is left from the latest price is
    /// (1 + move) / (1 + moved so far) − 1. Rough: the phase-so-far median covers only the part of the phase that has
    /// passed. Anchors are left alone.
    /// </summary>
    /// <param name="movedSoFar">Item id → latest price / phase-so-far median − 1, for items with enough hours.</param>
    public static StoreComparison AdjustForMoveSoFar(StoreComparison c, IReadOnlyDictionary<int, double> movedSoFar) =>
        c with
        {
            Rows = c.Rows.Select(r =>
            {
                if (r.Anchor || !movedSoFar.TryGetValue(r.ItemId, out var m) || !double.IsFinite(m) || m <= -1) return r;
                var vs = Remaining(r.VsDiv, m);
                return r with
                {
                    VsDiv = vs, LoVsDiv = Remaining(r.LoVsDiv, m), HiVsDiv = Remaining(r.HiVsDiv, m),
                    NetVsDiv = (1 + vs) * (1 - SwitchCost) - 1, MovedSoFar = m,
                };
            }).ToList(),
        };

    public static double Remaining(double move, double movedSoFar) => (1 + move) / (1 + movedSoFar) - 1;

    /// <summary>The worst past league's change against holding Divines, after switching costs.</summary>
    public static double WorstNet(StoreRow r) => (1 + r.LoVsDiv) * (1 - SwitchCost) - 1;

    private static double ExMove(IReadOnlyList<PhaseValue> values, int from, int to)
    {
        var a = values.FirstOrDefault(v => v.Phase == from);
        var b = values.FirstOrDefault(v => v.Phase == to);
        return a.PriceEx > 0 && b.PriceEx > 0 && a.Suspect is null && b.Suspect is null ? Math.Log(b.PriceEx / a.PriceEx) : double.NaN;
    }

    private static double Pct(IEnumerable<double> logs)
    {
        var xs = logs.Where(v => !double.IsNaN(v)).ToList();
        return xs.Count == 0 ? double.NaN : Math.Exp(Median(xs)) - 1;
    }

    private static double Median(IEnumerable<double> values)
    {
        var xs = values.OrderBy(v => v).ToList();
        if (xs.Count == 0) return double.NaN;
        return xs.Count % 2 == 1 ? xs[xs.Count / 2] : (xs[xs.Count / 2 - 1] + xs[xs.Count / 2]) / 2;
    }
}
