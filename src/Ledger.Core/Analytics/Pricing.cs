namespace Ledger.Core.Analytics;

/// <summary>Database ids of the three anchors.</summary>
public sealed record AnchorIds(int Divine, int Exalted, int Chaos)
{
    public bool IsAnchor(int id) => id == Divine || id == Exalted || id == Chaos;
}

/// <summary>One canonical market observation in one hour (item priced in quote).</summary>
public readonly record struct PairObs(
    int Item, int Quote, long VolItem, long VolQuote,
    long StockItemHi, long StockQuoteHi, long LoItem, long LoQuote, long HiItem, long HiQuote)
{
    public bool Traded => VolItem > 0 && VolQuote > 0;
    public double Vwap => (double)VolQuote / VolItem;

    /// <summary>Executed band width relative to VWAP; 0 when the band is a single price or unknown.</summary>
    public double BandRel
    {
        get
        {
            if (!Traded || LoItem <= 0 || HiItem <= 0) return 0;
            var lo = (double)LoQuote / LoItem;
            var hi = (double)HiQuote / HiItem;
            return Math.Max(0, (hi - lo) / Vwap);
        }
    }
}

/// <summary>Anchor cross rates known as of an hour: Ex per Divine and Ex per Chaos.</summary>
public sealed record AnchorRates(double? DivEx, double? ChaosEx, bool DivExObserved, bool ChaosExObserved)
{
    public static readonly AnchorRates Unknown = new(null, null, false, false);
    public bool Complete => DivEx is > 0 && ChaosEx is > 0;
    public double? ChaosDiv => DivEx / ChaosEx;

    public double? ToEx(int quote, AnchorIds a) =>
        quote == a.Exalted ? 1.0 : quote == a.Divine ? DivEx : quote == a.Chaos ? ChaosEx : null;
}

public readonly record struct PricePoint(
    int Item, double PriceEx, double PriceDiv, double PriceChaos, long VolItem, double VolEx,
    int ViaId, int NPairs, double BandRel, long StockItem, double Confidence);

public sealed record HourPricing(AnchorRates Rates, IReadOnlyList<PricePoint> Prices, HourActivity Activity);

public readonly record struct HourActivity(double VolumeEx, int MarketsListed, int MarketsActive, int ItemsTraded);

/// <summary>
/// Prices one league-hour. Price = Σ(value in Ex) / Σ(item units) over the item's traded direct pairs
/// against the anchors; the dominant pair (by value) is the "via" path. Pairs between two non-anchor
/// items (~5% of rows) are not used for pricing in v1. Anchor rates carry forward from earlier hours
/// when an anchor pair did not trade (never from later hours: no look-ahead).
/// </summary>
public static class Pricer
{
    /// <summary>Volume in Div at which confidence reaches 0.5.</summary>
    public const double HalfConfidenceDiv = 0.5;

    /// <summary>Weight of the previous hour's rates, in Div traded. Small next to a liquid hour (thousands of Div), it keeps a
    /// ghost market (permanent Hardcore: 3–17 Div an hour, fills at 100 and at 1000 Ex on the same day) from jerking the
    /// rate, and decides alone when nothing traded. An exponential smoothing whose memory shortens as volume grows.</summary>
    public const double PriorWeightDiv = 25;

    /// <summary>
    /// The three anchor pairs (Div|Ex, Chaos|Ex, Div|Chaos) are three observations of two unknowns. Each is weighted by
    /// the value it traded (in Div) and the rates are the weighted least-squares fit on log rates, so the liquid side of
    /// the triangle sets the rate. Taking the direct pair whatever its size let a thin Div|Ex (82 Div at 901–5000 Ex in
    /// Standard on 2026-12-08, against 6,671 Div traded for Chaos) set Div:Ex 2× off poe.ninja, which prices each
    /// item on its highest-volume pair (docs/thirdparty-tools.md §1a). The previous hour's rates join with a fixed weight
    /// so that thin hours lean on history and one traded pair still gives both rates.
    /// </summary>
    public static AnchorRates Rates(IReadOnlyList<PairObs> obs, AnchorIds a, AnchorRates previous)
    {
        PairObs? Direct(int item, int quote)
        {
            foreach (var o in obs)
                if (o.Item == item && o.Quote == quote && o.Traded) return o;
            return null;
        }

        var de = Direct(a.Divine, a.Exalted);
        var ce = Direct(a.Chaos, a.Exalted);
        var dc = Direct(a.Divine, a.Chaos);
        bool divObs = de is not null || (dc is not null && ce is not null), chaosObs = ce is not null || (dc is not null && de is not null);

        // Chaos per Div, roughly, to size the Chaos|Ex trade in Div.
        var chaosPerDiv = dc?.Vwap ?? previous.ChaosDiv ?? (de is { } d0 && ce is { } c0 ? d0.Vwap / c0.Vwap : (double?)null);
        double w1 = de?.VolItem ?? 0, w3 = dc?.VolItem ?? 0;
        double w2 = ce is { } c && chaosPerDiv is > 0 ? c.VolItem / chaosPerDiv.Value : 0;
        double la = de is { } x1 ? Math.Log(x1.Vwap) : 0, lb = ce is { } x2 ? Math.Log(x2.Vwap) : 0, lc = dc is { } x3 ? Math.Log(x3.Vwap) : 0;

        // Previous rates as weak observations of the two unknowns directly.
        double p1 = 0, p2 = 0, lpa = 0, lpb = 0;
        if (previous.DivEx is > 0) { p1 = PriorWeightDiv; lpa = Math.Log(previous.DivEx.Value); }
        if (previous.ChaosEx is > 0) { p2 = PriorWeightDiv; lpb = Math.Log(previous.ChaosEx.Value); }

        // Normal equations of Σ w1(x−a)² + w2(y−b)² + w3(x−y−c)² + p1(x−pa)² + p2(y−pb)².
        double a11 = w1 + w3 + p1, a12 = -w3, a22 = w2 + w3 + p2;
        double b1 = w1 * la + w3 * lc + p1 * lpa, b2 = w2 * lb - w3 * lc + p2 * lpb;
        var det = a11 * a22 - a12 * a12;
        if (det > 1e-12)
        {
            var x = (b1 * a22 - a12 * b2) / det;
            var y = (a11 * b2 - a12 * b1) / det;
            return new AnchorRates(Math.Exp(x), Math.Exp(y), divObs, chaosObs);
        }

        // Not enough to pin both: keep what is known.
        double? divEx = de?.Vwap ?? previous.DivEx, chaosEx = ce?.Vwap ?? previous.ChaosEx;
        if (de is null && dc is not null && chaosEx is not null) divEx = dc.Value.Vwap * chaosEx;
        if (ce is null && dc is not null && divEx is not null) chaosEx = divEx / dc.Value.Vwap;
        return new AnchorRates(divEx, chaosEx, divObs, chaosObs);
    }

    public static HourPricing PriceHour(IReadOnlyList<PairObs> obs, AnchorIds a, AnchorRates previous)
    {
        var rates = Rates(obs, a, previous);
        var prices = new List<PricePoint>();
        var activity = new HourActivity(
            obs.Where(o => o.Traded).Sum(o => o.VolQuote * (rates.ToEx(o.Quote, a) ?? 0)),
            obs.Count, obs.Count(o => o.Traded), 0);

        if (!rates.Complete) return new HourPricing(rates, prices, activity);
        double divEx = rates.DivEx!.Value, chaosEx = rates.ChaosEx!.Value;

        // Non-anchor items: aggregate direct anchor pairs that agree with each other.
        foreach (var g in obs.Where(o => !a.IsAnchor(o.Item) && a.IsAnchor(o.Quote)).GroupBy(o => o.Item))
        {
            long units = 0, stock = 0;
            double valueEx = 0, bestValue = -1, band = 0;
            int via = 0, n = 0;
            var consensus = ConsensusEx(g, rates, a);
            foreach (var o in g)
            {
                stock += o.StockItemHi;
                if (!o.Traded) continue;
                var v = o.VolQuote * rates.ToEx(o.Quote, a)!.Value;
                if (consensus is { } m && Math.Abs(Math.Log(v / o.VolItem / m)) > Math.Log(MaxPairDisagreement)) continue;
                units += o.VolItem;
                valueEx += v;
                n++;
                if (v > bestValue) { bestValue = v; via = o.Quote; band = o.BandRel; }
            }
            if (units == 0 || valueEx <= 0) continue;
            var pEx = valueEx / units;
            prices.Add(new PricePoint(g.Key, pEx, pEx / divEx, pEx / chaosEx, units, valueEx, via, n, band, stock,
                Confidence(valueEx / divEx, band)));
        }

        // Anchors: their own cross rates; volume is every unit of the anchor traded against another anchor.
        void AddAnchor(int id, double pEx, bool observed)
        {
            long units = 0, stock = 0;
            double valueEx = 0, band = 0;
            int n = 0, via = 0;
            foreach (var o in obs)
            {
                if (!a.IsAnchor(o.Item) || !a.IsAnchor(o.Quote)) continue;
                stock += o.Item == id ? o.StockItemHi : o.Quote == id ? o.StockQuoteHi : 0;
                if (!o.Traded) continue;
                if (o.Item == id) { units += o.VolItem; valueEx += o.VolItem * pEx; n++; via = o.Quote; band = Math.Max(band, o.BandRel); }
                else if (o.Quote == id) { units += o.VolQuote; valueEx += o.VolQuote * pEx; n++; via = o.Item; }
            }
            if (!observed && n == 0) return;
            prices.Add(new PricePoint(id, pEx, pEx / divEx, pEx / chaosEx, units, valueEx, via, n, band, stock,
                Confidence(valueEx / divEx, band)));
        }
        AddAnchor(a.Divine, divEx, rates.DivExObserved);
        AddAnchor(a.Chaos, chaosEx, rates.ChaosExObserved);
        AddAnchor(a.Exalted, 1.0, rates.DivExObserved || rates.ChaosExObserved);

        return new HourPricing(rates, prices, activity with { ItemsTraded = prices.Count });
    }

    /// <summary>A pair whose per-unit price differs from the hour's consensus by more than this factor is dropped.</summary>
    public const double MaxPairDisagreement = 3;

    /// <summary>
    /// Units-weighted median of the per-unit Ex price over an item's traded pairs in one hour; null with fewer than two pairs.
    /// Needed because Σvalue/Σunits lets one mistyped fill dominate: for items worth well under a Divine, about 10% of hours
    /// carry a Divine-pair fill at 1+ Div per unit (e.g. 28 Div for 4 runes worth ~10 Ex each), outweighing every honest pair.
    /// </summary>
    private static double? ConsensusEx(IEnumerable<PairObs> pairs, AnchorRates rates, AnchorIds a)
    {
        var xs = pairs.Where(o => o.Traded).Select(o => (p: o.VolQuote * rates.ToEx(o.Quote, a)!.Value / o.VolItem, w: (double)o.VolItem)).ToList();
        return xs.Count < 2 ? null : Lifecycle.WeightedMedian(xs);
    }

    /// <summary>0..1: grows with traded value (in Div), shrinks with a wide executed band.</summary>
    public static double Confidence(double volumeDiv, double bandRel) =>
        volumeDiv / (volumeDiv + HalfConfidenceDiv) / (1 + Math.Max(0, bandRel));
}
