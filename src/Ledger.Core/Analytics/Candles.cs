namespace Ledger.Core.Analytics;

public readonly record struct Ohlc(double Open, double High, double Low, double Close)
{
    public Ohlc Add(double p) => new(Open, Math.Max(High, p), Math.Min(Low, p), p);
    public static Ohlc Of(double p) => new(p, p, p, p);
}

public sealed record Candle(long Ts, Ohlc Ex, Ohlc Div, Ohlc Chaos, long VolItem, double VolEx, long Stock);

public readonly record struct PriceObs(long Hour, double PriceEx, double PriceDiv, double PriceChaos, long VolItem, double VolEx, long Stock);

/// <summary>
/// Candles from hourly VWAPs (open = first hour, close = last, high/low = extreme hourly VWAPs),
/// aligned to UTC bucket starts. Stock is the last hour's value.
/// </summary>
public static class Candles
{
    public static long BucketSeconds(string interval) => interval switch
    {
        "1h" => 3600,
        "4h" => 4 * 3600,
        "1d" => 24 * 3600,
        _ => throw new ArgumentOutOfRangeException(nameof(interval), interval, "1h, 4h or 1d"),
    };

    public static long BucketStart(long hour, string interval) => hour - hour % BucketSeconds(interval);

    public static List<Candle> Build(IEnumerable<PriceObs> ordered, string interval)
    {
        var size = BucketSeconds(interval);
        var result = new List<Candle>();
        Candle? cur = null;
        foreach (var o in ordered)
        {
            var b = o.Hour - o.Hour % size;
            if (cur is null || cur.Ts != b)
            {
                if (cur is not null) result.Add(cur);
                cur = new Candle(b, Ohlc.Of(o.PriceEx), Ohlc.Of(o.PriceDiv), Ohlc.Of(o.PriceChaos), o.VolItem, o.VolEx, o.Stock);
            }
            else
            {
                cur = new Candle(b, cur.Ex.Add(o.PriceEx), cur.Div.Add(o.PriceDiv), cur.Chaos.Add(o.PriceChaos),
                    cur.VolItem + o.VolItem, cur.VolEx + o.VolEx, o.Stock);
            }
        }
        if (cur is not null) result.Add(cur);
        return result;
    }
}

public readonly record struct EnvelopePoint(int AgeHours, double Median, double Lo, double Hi, int N);

/// <summary>Envelope of several leagues' series aligned by league age: median and min–max per age.</summary>
public static class Envelope
{
    /// <summary>Rolling (trailing) median smoothing of an hourly series keyed by age.</summary>
    public static SortedDictionary<int, double> Smooth(IReadOnlyList<(int age, double value)> series, int windowHours)
    {
        var result = new SortedDictionary<int, double>();
        var window = new List<double>();
        int lo = 0;
        for (var i = 0; i < series.Count; i++)
        {
            while (series[lo].age <= series[i].age - windowHours) lo++;
            window.Clear();
            for (var j = lo; j <= i; j++) window.Add(series[j].value);
            result[series[i].age] = Indicators.Median(window);
        }
        return result;
    }

    /// <param name="leagues">Each league's smoothed value by age.</param>
    /// <param name="step">Age resolution of the output, in hours.</param>
    public static List<EnvelopePoint> Build(IReadOnlyList<SortedDictionary<int, double>> leagues, int step)
    {
        var result = new List<EnvelopePoint>();
        if (leagues.Count == 0) return result;
        var maxAge = leagues.Max(l => l.Count == 0 ? 0 : l.Keys.Max());
        var values = new List<double>();
        for (var age = 0; age <= maxAge; age += step)
        {
            values.Clear();
            foreach (var l in leagues)
                if (ValueAt(l, age, step * 2) is double v) values.Add(v);
            if (values.Count == 0) continue;
            result.Add(new EnvelopePoint(age, Indicators.Median([.. values]), values.Min(), values.Max(), values.Count));
        }
        return result;
    }

    private static double? ValueAt(SortedDictionary<int, double> l, int age, int tolerance)
    {
        if (l.TryGetValue(age, out var v)) return v;
        // Last value at or before age, within tolerance (dictionary is small: a linear scan is fine per step).
        double? best = null;
        foreach (var (a, x) in l)
        {
            if (a > age) break;
            if (a >= age - tolerance) best = x;
        }
        return best;
    }
}
