namespace Ledger.Core.Analytics;

/// <summary>A league-age window, in days since league start: [FromDay, ToDay).</summary>
public sealed record Phase(int Index, int FromDay, int? ToDay)
{
    public string Label => ToDay is null ? Loc.T($"day {FromDay}+", $"день {FromDay}+") : Loc.T($"day {FromDay}–{ToDay}", $"день {FromDay}–{ToDay}");
    public bool Contains(double day) => day >= FromDay && (ToDay is null || day < ToDay);
}

/// <summary>An item's typical price within one phase of one league. <see cref="Suspect"/> says why the value is
/// not trusted (too few traded hours, an isolated spike); suspect values are kept for display but left out of
/// aggregates and moves.
/// <para>The prices are in the roles of <see cref="Unit"/>: as stored, Div, Ex and Chaos; <see cref="InUnit"/> rotates them so that
/// <see cref="PriceDiv"/> holds the yardstick, <see cref="PriceEx"/> the other unit and <see cref="PriceChaos"/> the third.</para></summary>
public readonly record struct PhaseValue(int Phase, double PriceDiv, double PriceEx, double VolDiv, int HoursTraded, string? Suspect = null,
    double PriceChaos = 0)
{
    /// <summary>This value with its prices in the current unit's roles (see <see cref="Unit.Rotate"/>). Volume stays in Divines.</summary>
    public PhaseValue InUnit()
    {
        var (y, o, t) = Unit.Rotate(PriceDiv, PriceEx, PriceChaos);
        return this with { PriceDiv = y, PriceEx = o, PriceChaos = t };
    }
}

/// <summary>Across leagues: the item's level in a phase, as an index (100 = the item's own median over all phases of that league).</summary>
public readonly record struct PhaseAggregate(int Phase, double MedianIndex, double LoIndex, double HiIndex, double MedianDiv, double MedianEx, int N,
    double MedianChaos = 0);

/// <summary>Across leagues: the return from holding the item from one phase to a later one.</summary>
public readonly record struct PhaseMove(int FromPhase, int ToPhase, double MedianDiv, double LoDiv, double HiDiv, double MedianEx, double LoEx, double HiEx, int N, double Agree, int Excluded = 0,
    double AgreeEx = 0, double MedianChaos = 0, double LoChaos = 0, double HiChaos = 0, double AgreeChaos = 0);

/// <summary>
/// Item lifecycle by league age, from past leagues. Per league, each phase's price is the volume-weighted median of
/// the hourly VWAPs inside the phase (only phases with at least <see cref="MinHoursTraded"/> traded hours count).
/// Across leagues we report medians and min–max, never a fitted curve: there are only a handful of leagues.
/// </summary>
public static class Lifecycle
{
    public const int MinHoursTraded = 6;

    /// <summary>A phase value on fewer traded hours than this is suspect: end-of-league tails and one-off fills.</summary>
    public const int SolidHoursTraded = 24;

    /// <summary>A phase price this many times above (or below) every neighbouring phase of the same league is an
    /// isolated spike. With only one neighbour (first or last phase) the bar is higher.</summary>
    public const double SpikeRatio = 4;
    public const double EdgeSpikeRatio = 8;

    public static readonly IReadOnlyList<Phase> Phases =
    [
        new(0, 0, 3), new(1, 3, 7), new(2, 7, 14), new(3, 14, 30), new(4, 30, 60), new(5, 60, 120), new(6, 120, null),
    ];

    public static Phase PhaseOf(double day) => Phases.First(p => p.Contains(Math.Max(0, day)));

    /// <param name="series">Hourly observations of one item in one league, with league age in hours.</param>
    public static List<PhaseValue> PhaseValues(IReadOnlyList<(double ageHours, double priceDiv, double priceEx, double volEx, double divEx, double priceChaos)> series)
    {
        var result = new List<PhaseValue>();
        foreach (var p in Phases)
        {
            var inPhase = series.Where(o => p.Contains(o.ageHours / 24)).ToList();
            if (inPhase.Count < MinHoursTraded) continue;
            // Plain median of the hourly prices: weighting by traded value lets one mistyped fill decide a phase.
            result.Add(new PhaseValue(p.Index,
                Indicators.Median(inPhase.Select(o => o.priceDiv).ToList()),
                Indicators.Median(inPhase.Select(o => o.priceEx).ToList()),
                inPhase.Sum(o => o.divEx > 0 ? o.volEx / o.divEx : 0),
                inPhase.Count,
                PriceChaos: Indicators.Median(inPhase.Select(o => o.priceChaos).ToList())));
        }
        return FlagSuspects(result);
    }

    /// <summary>Marks values that rest on too few traded hours or stand out as isolated spikes (see
    /// <see cref="SolidHoursTraded"/>, <see cref="SpikeRatio"/>).</summary>
    public static List<PhaseValue> FlagSuspects(IReadOnlyList<PhaseValue> values)
    {
        var byPhase = values.OrderBy(v => v.Phase).ToList();
        var result = new List<PhaseValue>(byPhase.Count);
        for (var i = 0; i < byPhase.Count; i++)
        {
            var v = byPhase[i];
            string? why = null;
            if (v.HoursTraded < SolidHoursTraded) why = $"only {v.HoursTraded} traded hours";
            else
            {
                var neighbours = new List<double>();
                if (i > 0 && byPhase[i - 1].Phase == v.Phase - 1) neighbours.Add(byPhase[i - 1].PriceDiv);
                if (i + 1 < byPhase.Count && byPhase[i + 1].Phase == v.Phase + 1) neighbours.Add(byPhase[i + 1].PriceDiv);
                // The first phase is exempt from the one-neighbour rule: a launch premium that collapses by day 3–7 is
                // a real effect (the week-1 premium), not a data artifact.
                var firstOnly = i == 0 && neighbours.Count == 1;
                if (!firstOnly && neighbours.Count > 0 && v.PriceDiv > 0 && neighbours.All(n => n > 0))
                {
                    var bar = neighbours.Count == 1 ? EdgeSpikeRatio : SpikeRatio;
                    var up = neighbours.Min(n => v.PriceDiv / n);
                    var down = neighbours.Min(n => n / v.PriceDiv);
                    if (up >= bar) why = $"spike: {up:F0}x the neighbouring phase{(neighbours.Count > 1 ? "s" : "")}";
                    else if (down >= bar) why = $"dip: 1/{down:F0} of the neighbouring phase{(neighbours.Count > 1 ? "s" : "")}";
                }
            }
            result.Add(v with { Suspect = why });
        }
        return result;
    }

    /// <param name="leagues">Per league, its phase values for one item.</param>
    /// <param name="useEx">Index on Ex prices (for the Divine itself, which is constant in Div).</param>
    public static List<PhaseAggregate> Aggregate(IReadOnlyList<IReadOnlyList<PhaseValue>> leagues, bool useEx = false)
    {
        var indexed = leagues.Select(l => l.Where(v => v.Suspect is null).ToList()).Where(l => l.Count > 0).Select(l =>
        {
            var med = Indicators.Median(l.Select(v => Price(v, useEx)).ToList());
            return l.Select(v => (v, idx: 100 * Price(v, useEx) / med)).ToList();
        }).ToList();

        var result = new List<PhaseAggregate>();
        foreach (var p in Phases)
        {
            var at = indexed.SelectMany(l => l.Where(x => x.v.Phase == p.Index)).ToList();
            if (at.Count == 0) continue;
            result.Add(new PhaseAggregate(p.Index,
                Indicators.Median(at.Select(x => x.idx).ToList()), at.Min(x => x.idx), at.Max(x => x.idx),
                Indicators.Median(at.Select(x => x.v.PriceDiv).ToList()), Indicators.Median(at.Select(x => x.v.PriceEx).ToList()),
                at.Count, Indicators.Median(at.Select(x => x.v.PriceChaos).ToList())));
        }
        return result;
    }

    /// <summary>Hold-period returns between every pair of phases, from leagues that have both.</summary>
    public static List<PhaseMove> Moves(IReadOnlyList<IReadOnlyList<PhaseValue>> leagues)
    {
        var result = new List<PhaseMove>();
        foreach (var from in Phases)
            foreach (var to in Phases.Where(t => t.Index > from.Index))
            {
                var all = leagues.Select(l => (a: l.FirstOrDefault(v => v.Phase == from.Index), b: l.FirstOrDefault(v => v.Phase == to.Index)))
                    .Where(x => x.a.PriceDiv > 0 && x.b.PriceDiv > 0 && x.a.HoursTraded > 0 && x.b.HoursTraded > 0).ToList();
                var pairs = all.Where(x => x.a.Suspect is null && x.b.Suspect is null).ToList();
                if (pairs.Count == 0) continue;
                var div = pairs.Select(x => x.b.PriceDiv / x.a.PriceDiv - 1).ToList();
                var ex = pairs.Select(x => x.b.PriceEx / x.a.PriceEx - 1).ToList();
                // Chaos prices are missing (0) in values built before they were stored: then the Chaos stats stay 0.
                var chaos = pairs.Where(x => x.a.PriceChaos > 0 && x.b.PriceChaos > 0).Select(x => x.b.PriceChaos / x.a.PriceChaos - 1).ToList();
                var median = Indicators.Median([.. div]);
                var agree = div.Count(r => Math.Sign(r) == Math.Sign(median)) / (double)div.Count;
                var chaosMedian = chaos.Count == 0 ? 0 : Indicators.Median([.. chaos]);
                result.Add(new PhaseMove(from.Index, to.Index, median, div.Min(), div.Max(), Indicators.Median([.. ex]), ex.Min(), ex.Max(), pairs.Count, agree,
                    all.Count - pairs.Count, ex.Count(r => Math.Sign(r) == Math.Sign(Indicators.Median([.. ex]))) / (double)ex.Count,
                    chaosMedian, chaos.Count == 0 ? 0 : chaos.Min(), chaos.Count == 0 ? 0 : chaos.Max(),
                    chaos.Count == 0 ? 0 : chaos.Count(r => Math.Sign(r) == Math.Sign(chaosMedian)) / (double)chaos.Count));
            }
        return result;
    }

    private static double Price(PhaseValue v, bool useEx) => useEx ? v.PriceEx : v.PriceDiv;

    public static double WeightedMedian(IEnumerable<(double value, double weight)> xs)
    {
        var list = xs.OrderBy(x => x.value).ToList();
        var total = list.Sum(x => Math.Max(x.weight, 1e-9));
        double acc = 0;
        foreach (var (v, w) in list)
        {
            acc += Math.Max(w, 1e-9);
            if (acc >= total / 2) return v;
        }
        return list[^1].value;
    }
}
