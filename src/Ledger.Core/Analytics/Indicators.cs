namespace Ledger.Core.Analytics;

/// <summary>One hourly observation of an item's price (only hours in which it traded).</summary>
public readonly record struct SeriesObs(long Hour, double PriceDiv, double PriceEx, long VolItem, double VolEx, long Stock, double Confidence);

public sealed record ItemStat(
    long Hour, double PriceDiv, double PriceEx,
    double? Chg1h, double? Chg24h, double? Chg7d,
    long Vol24hItem, double Vol24hEx, int HoursTraded24h, long Stock, double? StockChg24h,
    double? ZValue, double? Rsi14, double? Ma24hDiv, double? Ma7dDiv, double Confidence);

/// <summary>
/// Per-item indicators over an irregular hourly series. All windows look backwards only.
/// "Price" is the units-weighted rolling median of the last <see cref="SmoothHours"/> hours; moving averages are
/// plain means of that smoothed price over the window, so single-hour spikes in thin markets barely move them.
/// Changes compare smoothed prices against the as-of value at the lag, tolerating staleness
/// of up to half the lag (min 2h); otherwise the change is null.
/// </summary>
public static class Indicators
{
    public const int SmoothHours = 6;
    private const long H = 3600;

    /// <param name="useEx">Measure in Ex instead of Div (used for the Divine itself).</param>
    public static List<ItemStat> Compute(IReadOnlyList<SeriesObs> s, long fromHour, bool useEx = false)
    {
        var result = new List<ItemStat>();
        if (s.Count == 0) return result;
        double P(SeriesObs o) => useEx ? o.PriceEx : o.PriceDiv;

        var smooth = new double[s.Count];
        int lo = 0;
        for (var i = 0; i < s.Count; i++)
        {
            while (s[lo].Hour <= s[i].Hour - SmoothHours * H) lo++;
            smooth[i] = WeightedMedian(s, lo, i, P);
        }

        // RSI(14) on smoothed observation-to-observation changes, Wilder smoothing.
        var rsi = new double?[s.Count];
        double avgGain = 0, avgLoss = 0;
        for (var i = 1; i < s.Count; i++)
        {
            var d = Math.Log(smooth[i] / smooth[i - 1]);
            double gain = Math.Max(0, d), loss = Math.Max(0, -d);
            if (i <= 14) { avgGain += gain / 14; avgLoss += loss / 14; }
            else { avgGain = (avgGain * 13 + gain) / 14; avgLoss = (avgLoss * 13 + loss) / 14; }
            if (i >= 14) rsi[i] = avgLoss == 0 ? (avgGain == 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
        }

        int w24 = 0, w7 = 0;
        for (var i = 0; i < s.Count; i++)
        {
            var h = s[i].Hour;
            while (s[w24].Hour <= h - 24 * H) w24++;
            while (s[w7].Hour <= h - 168 * H) w7++;
            if (h < fromHour) continue;

            long vol24 = 0; double volEx24 = 0, ma24Num = 0, ma24Den = 0;
            for (var j = w24; j <= i; j++) { vol24 += s[j].VolItem; volEx24 += s[j].VolEx; ma24Num += smooth[j]; ma24Den += 1; }
            double ma7Num = 0, ma7Den = 0;
            var logs = new List<double>(i - w7 + 1);
            for (var j = w7; j <= i; j++) { ma7Num += smooth[j]; ma7Den += 1; logs.Add(Math.Log(P(s[j]))); }

            double? z = null;
            if (logs.Count >= 12)
            {
                var med = Median(logs);
                var mad = Median(logs.Select(x => Math.Abs(x - med)).ToList()) * 1.4826;
                if (mad > 1e-9) z = (Math.Log(P(s[i])) - med) / mad;
            }

            var stock24 = AsOf(s, i, h - 24 * H, 12 * H);
            result.Add(new ItemStat(
                h, useEx ? s[i].PriceDiv : smooth[i], useEx ? smooth[i] : s[i].PriceEx,
                Change(smooth, s, i, 1), Change(smooth, s, i, 24), Change(smooth, s, i, 168),
                vol24, volEx24, i - w24 + 1, s[i].Stock,
                stock24 is int k && s[k].Stock > 0 ? (double)s[i].Stock / s[k].Stock - 1 : null,
                z, rsi[i],
                ma24Den > 0 ? ma24Num / ma24Den : null,
                ma7Den > 0 ? ma7Num / ma7Den : null,
                s[i].Confidence));
        }
        return result;
    }

    private static double? Change(double[] smooth, IReadOnlyList<SeriesObs> s, int i, int lagHours)
    {
        var k = AsOf(s, i, s[i].Hour - lagHours * H, Math.Max(2, lagHours / 2) * H);
        return k is int j && smooth[j] > 0 ? smooth[i] / smooth[j] - 1 : null;
    }

    /// <summary>Index of the last observation at or before <paramref name="target"/>, if not older than the tolerance.</summary>
    private static int? AsOf(IReadOnlyList<SeriesObs> s, int i, long target, long tolerance)
    {
        for (var j = i - 1; j >= 0; j--)
        {
            if (s[j].Hour > target) continue;
            return s[j].Hour >= target - tolerance ? j : null;
        }
        return null;
    }

    public static double WeightedMedian(IReadOnlyList<SeriesObs> s, int from, int to, Func<SeriesObs, double> price)
    {
        if (from == to) return price(s[from]);
        var items = new List<(double p, double w)>(to - from + 1);
        double total = 0;
        for (var j = from; j <= to; j++)
        {
            // Unweighted: thin CX markets fill in small integer-ratio lots, and weighting by value or units lets one odd
            // lot (a few units at an absurd price, or a bulk dump at a tenth of it) decide the price.
            const double w = 1;
            items.Add((price(s[j]), w));
            total += w;
        }
        items.Sort((x, y) => x.p.CompareTo(y.p));
        double acc = 0;
        foreach (var (p, w) in items)
        {
            acc += w;
            if (acc >= total / 2) return p;
        }
        return items[^1].p;
    }

    public static double Median(List<double> xs)
    {
        xs.Sort();
        var n = xs.Count;
        return n % 2 == 1 ? xs[n / 2] : (xs[n / 2 - 1] + xs[n / 2]) / 2;
    }
}
