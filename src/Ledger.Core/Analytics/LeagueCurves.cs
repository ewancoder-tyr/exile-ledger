namespace Ledger.Core.Analytics;

/// <summary>One league's daily price of an item, by league day.</summary>
public sealed record DayPoint(int Day, double PriceDiv, double PriceEx, int HoursTraded);

/// <summary>The past-league band on one day: median and min..max of the price relative to the league's start level.</summary>
public sealed record BandPoint(int Day, double Median, double Lo, double Hi, int N);

/// <summary>
/// League-overlay charts: each league's daily price as an index against its own start level (the median of its first
/// <see cref="StartDays"/> traded days), so leagues with different price levels share one scale; plus the band across
/// past leagues per day. A day is used only when the item traded in at least <see cref="MinHours"/> hours of it.
/// </summary>
public static class LeagueCurves
{
    public const int StartDays = 3;
    public const int MinHours = 6;
    public const int MinLeagues = 2;

    /// <summary>The league's start level (Div), or null when it did not trade enough in its first days.</summary>
    public static double? StartLevel(IReadOnlyList<DayPoint> points)
    {
        var first = points.Where(p => p.HoursTraded >= MinHours && p.Day < StartDays + 4).OrderBy(p => p.Day).Take(StartDays).Select(p => p.PriceDiv).ToList();
        return first.Count == 0 ? null : Median(first);
    }

    public static List<BandPoint> Band(IReadOnlyList<IReadOnlyList<DayPoint>> pastLeagues)
    {
        var indexed = new List<Dictionary<int, double>>();
        foreach (var league in pastLeagues)
        {
            if (StartLevel(league) is not { } start || start <= 0) continue;
            indexed.Add(league.Where(p => p.HoursTraded >= MinHours && p.PriceDiv > 0).ToDictionary(p => p.Day, p => p.PriceDiv / start));
        }
        var days = indexed.SelectMany(d => d.Keys).Distinct().Order();
        var band = new List<BandPoint>();
        foreach (var day in days)
        {
            var xs = indexed.Where(d => d.ContainsKey(day)).Select(d => d[day]).ToList();
            if (xs.Count < MinLeagues) continue;
            band.Add(new BandPoint(day, Median(xs), xs.Min(), xs.Max(), xs.Count));
        }
        return band;
    }

    private static double Median(List<double> xs)
    {
        xs.Sort();
        return xs.Count % 2 == 1 ? xs[xs.Count / 2] : (xs[xs.Count / 2 - 1] + xs[xs.Count / 2]) / 2;
    }
}
