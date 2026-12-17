namespace Ledger.Core.Analytics;

/// <summary>A look-back window for the overview's movers lists.</summary>
public sealed record MoverWindow(string Key, int Hours, int ThenHours)
{
    public static readonly IReadOnlyList<MoverWindow> All =
    [
        new("24h", 24, 6), new("3d", 72, 12), new("7d", 168, 24), new("14d", 336, 24),
    ];

    public static MoverWindow? Parse(string? key) =>
        key is null ? All[0] : All.FirstOrDefault(w => string.Equals(w.Key, key, StringComparison.OrdinalIgnoreCase));

    /// <summary>Hours of data a computation needs, counted back from the as-of hour.</summary>
    public int LookbackHours => Hours + ThenHours;
}

/// <summary>One hour of one item, as stored in price_hour.</summary>
public readonly record struct MoverObs(long Hour, double PriceDiv, double PriceEx, long VolItem, double VolEx);

public readonly record struct MoverStat(double PriceNow, double? PriceThen, double? Change, double VolDiv, int HoursTraded, long LastHour);

/// <summary>
/// Price change and traded value of an item over a window ending at the as-of hour.
/// Both ends are plain (unweighted) medians of the hourly VWAPs over <see cref="MoverWindow.ThenHours"/>h: the last ones
/// before as-of, and the ones ending at as-of minus the window. Unweighted on purpose: in thin markets CX fills come in
/// small integer-ratio lots (10 items for 1 Ex, 1 item for 1 Div) whose hourly VWAPs disagree by 10x across pairs, and
/// weighting by units lets one such lot decide the price. Each end needs <see cref="MinObs"/> traded hours, otherwise
/// the change is null.
/// </summary>
public static class Movers
{
    public const int MinObs = 3;
    private const long H = 3600;

    /// <param name="obs">The item's hourly observations, any order, covering at least the window's look-back.</param>
    /// <param name="useEx">Measure in Ex (for the Divine itself, or every item when Exalted is the unit).</param>
    /// <param name="volInEx">Traded value in Ex instead of Div.</param>
    public static MoverStat? Compute(IReadOnlyList<MoverObs> obs, long asOf, MoverWindow w, bool useEx = false, bool volInEx = false)
    {
        double P(MoverObs o) => useEx ? o.PriceEx : o.PriceDiv;
        var start = asOf - w.Hours * H;
        var inWindow = obs.Where(o => o.Hour > start && o.Hour <= asOf).ToList();
        if (inWindow.Count == 0) return null;

        var now = inWindow.Where(o => o.Hour > asOf - w.ThenHours * H).Select(P).ToList();
        var priceNow = Indicators.Median(now.Count > 0 ? now : [P(inWindow.MaxBy(o => o.Hour))]);

        var then = obs.Where(o => o.Hour > start - w.ThenHours * H && o.Hour <= start).Select(P).ToList();
        double? priceThen = then.Count >= MinObs && now.Count >= MinObs ? Indicators.Median(then) : null;

        var volDiv = inWindow.Sum(o => volInEx ? o.VolEx : o.PriceEx > 0 ? o.VolEx * o.PriceDiv / o.PriceEx : 0);
        return new MoverStat(priceNow, priceThen, priceThen is > 0 ? priceNow / priceThen - 1 : null,
            volDiv, inWindow.Count, inWindow.Max(o => o.Hour));
    }

    /// <summary>Liquidity bar for gainers/losers: traded value per day and the share of hours with trades.</summary>
    public static bool IsLiquid(MoverStat s, MoverWindow w, double minVolDivPerDay, long asOf) =>
        s.VolDiv >= minVolDivPerDay * w.Hours / 24.0
        && s.HoursTraded >= Math.Max(6, w.Hours / 4)
        && asOf - s.LastHour <= Math.Min(w.ThenHours, 6) * H;
}
