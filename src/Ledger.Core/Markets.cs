using System.Text.RegularExpressions;

namespace Ledger.Core;

/// <summary>One side-pair of numbers from a CX market digest, keyed by item path as received.</summary>
public sealed record RawSidePair(long A, long B);

/// <summary>A CX market exactly as received, with sides A and B in the order of <c>market_pair</c>.</summary>
public sealed record RawMarket(
    string League,
    ItemPath A,
    ItemPath B,
    RawSidePair Volume,
    RawSidePair LowestStock,
    RawSidePair HighestStock,
    RawSidePair LowestRatio,
    RawSidePair HighestRatio);

/// <summary>
/// A market-hour in canonical orientation: <see cref="Item"/> priced in <see cref="Quote"/>.
/// Ratios are stored as integer pairs exactly as received; <c>Lo*</c> is the pair with the lower
/// quote-per-item price, <c>Hi*</c> the higher one.
/// </summary>
public sealed record MarketHour(
    HourId Hour,
    string League,
    ItemPath Item,
    ItemPath Quote,
    long VolItem,
    long VolQuote,
    long StockItemLo,
    long StockItemHi,
    long StockQuoteLo,
    long StockQuoteHi,
    long LoItem,
    long LoQuote,
    long HiItem,
    long HiQuote)
{
    /// <summary>Hourly VWAP in quote per item, or null if nothing traded.</summary>
    public double? Vwap => VolItem > 0 && VolQuote > 0 ? (double)VolQuote / VolItem : null;
}

public static class Canonical
{
    /// <summary>
    /// Orientation rule: the side with the better <see cref="Anchors.QuotePriority"/> is the quote.
    /// Between two non-anchor items the lexicographically (ordinal) smaller path is the quote.
    /// </summary>
    public static bool BIsQuote(ItemPath a, ItemPath b)
    {
        var pa = Anchors.QuotePriority(a);
        var pb = Anchors.QuotePriority(b);
        if (pa != pb) return pb < pa;
        return string.CompareOrdinal(b.Value, a.Value) < 0;
    }

    public static MarketHour ToCanonical(HourId hour, RawMarket m)
    {
        var bIsQuote = BIsQuote(m.A, m.B);
        (long item, long quote) Pick(RawSidePair p) => bIsQuote ? (p.A, p.B) : (p.B, p.A);

        var vol = Pick(m.Volume);
        var sLo = Pick(m.LowestStock);
        var sHi = Pick(m.HighestStock);
        var r1 = Pick(m.LowestRatio);
        var r2 = Pick(m.HighestRatio);

        // The API's own "lowest/highest" naming is not trusted: order by quote-per-item.
        var p1 = r1.item > 0 ? (double)r1.quote / r1.item : double.NaN;
        var p2 = r2.item > 0 ? (double)r2.quote / r2.item : double.NaN;
        var swap = !double.IsNaN(p1) && !double.IsNaN(p2) && p2 < p1;
        var lo = swap ? r2 : r1;
        var hi = swap ? r1 : r2;

        return new MarketHour(
            hour, m.League,
            bIsQuote ? m.A : m.B,
            bIsQuote ? m.B : m.A,
            vol.item, vol.quote, sLo.item, sHi.item, sLo.quote, sHi.quote,
            lo.item, lo.quote, hi.item, hi.quote);
    }
}

public enum LeagueKind { Challenge, Standard, Private }

public static partial class LeagueNames
{
    [GeneratedRegex(@"\(PL\d+\)\s*$")]
    private static partial Regex PrivateRegex();

    public static bool IsPrivate(string name) => PrivateRegex().IsMatch(name);

    public static bool IsHardcore(string name) =>
        name.StartsWith("HC ", StringComparison.Ordinal) ||
        name.Contains("Hardcore", StringComparison.Ordinal) ||
        name.Contains("SSF HC", StringComparison.Ordinal);

    public static bool IsStandard(string name) =>
        name is "Standard" or "Hardcore" or "Early Access" or "HC Early Access";

    public static LeagueKind Classify(string name) =>
        IsPrivate(name) ? LeagueKind.Private : IsStandard(name) ? LeagueKind.Standard : LeagueKind.Challenge;
}
