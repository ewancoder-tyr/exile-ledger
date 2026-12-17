namespace Ledger.Core.Analytics;

/// <summary>One day of an item in a permanent league: daily close in each numeraire and traded value in Div.</summary>
public readonly record struct DailyObs(long Day, double Div, double Ex, double Chaos, double VolDiv);

/// <summary>Return distribution of holding an item for a fixed horizon, over every start day in the period.</summary>
public readonly record struct HoldStats(
    int HorizonDays, int Windows, double EffectiveN,
    double MedianDiv, double P10Div, double P90Div, double HitDiv,
    double MedianEx, double HitEx, double MedianChaos);

public readonly record struct ItemLongTerm(
    long FirstDay, long LastDay, int DaysTraded,
    double CagrDiv, double CagrEx, double AnnVol, double MaxDrawdown, double MedianVolDivPerDay,
    double LastDiv, double LastEx);

/// <summary>Effect of a dated event (a challenge league starting or ending) on the item: return from Before to After days around it.</summary>
public readonly record struct EventEffect(string Kind, int Events, double MedianDiv, double LoDiv, double HiDiv, double Agree);

/// <summary>
/// Long-horizon behaviour of items in a permanent league (Standard). Overlapping windows are not independent:
/// <see cref="HoldStats.EffectiveN"/> = span / horizon is the honest sample size, and it is small.
/// Prices are looked up as-of (last close at or before the day), at most <see cref="StaleDays"/> old.
/// </summary>
public static class LongTerm
{
    public const int StaleDays = 7;
    public const long Day = 86400;
    public static readonly int[] Horizons = [30, 90, 180, 365];

    /// <summary>The same days counted in the current <see cref="Unit"/>: the Div, Ex and Chaos columns rotate into its roles
    /// (yardstick, other, third) and traded value is converted at each day's rate, so every figure below is then against
    /// holding that unit.</summary>
    public static List<DailyObs> InUnit(IReadOnlyList<DailyObs> s) =>
        s.Select(o =>
        {
            var (y, x, t) = Unit.Rotate(o.Div, o.Ex, o.Chaos);
            return new DailyObs(o.Day, y, x, t, o.Div > 0 ? o.VolDiv * y / o.Div : 0);
        }).ToList();

    public static ItemLongTerm Summary(IReadOnlyList<DailyObs> s)
    {
        var first = s[0];
        var last = s[^1];
        var years = Math.Max((last.Day - first.Day) / (365.0 * Day), 1.0 / 365);
        double Cagr(double a, double b) => a > 0 && b > 0 ? Math.Pow(b / a, 1 / years) - 1 : double.NaN;

        var logRets = new List<double>();
        for (var i = 1; i < s.Count; i++)
            if (s[i].Day - s[i - 1].Day <= StaleDays * Day && s[i].Div > 0 && s[i - 1].Div > 0)
                logRets.Add(Math.Log(s[i].Div / s[i - 1].Div) / Math.Sqrt((s[i].Day - s[i - 1].Day) / (double)Day));
        var vol = logRets.Count > 2 ? StdDev(logRets) * Math.Sqrt(365) : double.NaN;

        double peak = 0, maxDd = 0;
        foreach (var o in s)
        {
            peak = Math.Max(peak, o.Div);
            if (peak > 0) maxDd = Math.Max(maxDd, 1 - o.Div / peak);
        }

        return new ItemLongTerm(first.Day, last.Day, s.Count, Cagr(first.Div, last.Div), Cagr(first.Ex, last.Ex), vol, maxDd,
            Indicators.Median(s.Select(o => o.VolDiv).ToList()), last.Div, last.Ex);
    }

    public static HoldStats? Hold(IReadOnlyList<DailyObs> s, int horizonDays)
    {
        var div = new List<double>();
        var ex = new List<double>();
        var chaos = new List<double>();
        for (var i = 0; i < s.Count; i++)
        {
            var j = AsOf(s, s[i].Day + horizonDays * Day);
            if (j is not int k || k <= i) continue;
            if (s[i].Div > 0 && s[k].Div > 0) div.Add(s[k].Div / s[i].Div - 1);
            if (s[i].Ex > 0 && s[k].Ex > 0) ex.Add(s[k].Ex / s[i].Ex - 1);
            if (s[i].Chaos > 0 && s[k].Chaos > 0) chaos.Add(s[k].Chaos / s[i].Chaos - 1);
        }
        if (div.Count < 5) return null;
        var span = (s[^1].Day - s[0].Day) / (double)Day;
        return new HoldStats(horizonDays, div.Count, Math.Max(1, (span - horizonDays) / horizonDays + 1),
            Indicators.Median([.. div]), Quantile(div, 0.1), Quantile(div, 0.9), div.Count(r => r >= 0) / (double)div.Count,
            ex.Count > 0 ? Indicators.Median([.. ex]) : double.NaN, ex.Count > 0 ? ex.Count(r => r >= 0) / (double)ex.Count : double.NaN,
            chaos.Count > 0 ? Indicators.Median([.. chaos]) : double.NaN);
    }

    /// <summary>Return from <paramref name="beforeDays"/> before each event to <paramref name="afterDays"/> after it.</summary>
    public static EventEffect? AroundEvents(IReadOnlyList<DailyObs> s, string kind, IEnumerable<long> eventDays, int beforeDays = 7, int afterDays = 30)
    {
        var rets = new List<double>();
        foreach (var e in eventDays)
        {
            var a = AsOf(s, e - beforeDays * Day);
            var b = AsOf(s, e + afterDays * Day);
            if (a is int i && b is int k && k > i && s[i].Div > 0 && s[k].Div > 0 && s[k].Day >= e) rets.Add(s[k].Div / s[i].Div - 1);
        }
        if (rets.Count == 0) return null;
        var med = Indicators.Median([.. rets]);
        return new EventEffect(kind, rets.Count, med, rets.Min(), rets.Max(), rets.Count(r => Math.Sign(r) == Math.Sign(med)) / (double)rets.Count);
    }

    private static int? AsOf(IReadOnlyList<DailyObs> s, long day)
    {
        int lo = 0, hi = s.Count - 1, found = -1;
        while (lo <= hi)
        {
            var mid = (lo + hi) / 2;
            if (s[mid].Day <= day) { found = mid; lo = mid + 1; }
            else hi = mid - 1;
        }
        return found >= 0 && s[found].Day >= day - StaleDays * Day ? found : null;
    }

    public static double Quantile(List<double> xs, double q)
    {
        var sorted = xs.OrderBy(x => x).ToList();
        var pos = q * (sorted.Count - 1);
        var lo = (int)Math.Floor(pos);
        var hi = Math.Min(lo + 1, sorted.Count - 1);
        return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
    }

    private static double StdDev(List<double> xs)
    {
        var mean = xs.Average();
        return Math.Sqrt(xs.Sum(x => (x - mean) * (x - mean)) / (xs.Count - 1));
    }
}
