namespace Ledger.Core;

/// <summary>Start of a UTC hour, as unix seconds. The CX API's change id.</summary>
public readonly record struct HourId(long UnixSeconds) : IComparable<HourId>
{
    public const long Seconds = 3600;

    /// <summary>First hour of the PoE2 CX history (2024-12-06 20:00 UTC).</summary>
    public static readonly HourId First = new(1733515200);

    public DateTime Utc => DateTimeOffset.FromUnixTimeSeconds(UnixSeconds).UtcDateTime;
    public HourId Next => new(UnixSeconds + Seconds);
    public HourId Previous => new(UnixSeconds - Seconds);
    public HourId AddHours(long hours) => new(UnixSeconds + hours * Seconds);
    public bool IsAligned => UnixSeconds % Seconds == 0;

    public static HourId FromUtc(DateTime utc) =>
        Floor(new DateTimeOffset(DateTime.SpecifyKind(utc, DateTimeKind.Utc)).ToUnixTimeSeconds());

    public static HourId Floor(long unixSeconds) => new(unixSeconds - (unixSeconds % Seconds + Seconds) % Seconds);

    /// <summary>Hour H is complete (and may be published) only after H + 1h.</summary>
    public DateTimeOffset CompletesAt => DateTimeOffset.FromUnixTimeSeconds(UnixSeconds + Seconds);

    public int CompareTo(HourId other) => UnixSeconds.CompareTo(other.UnixSeconds);
    public static bool operator <(HourId a, HourId b) => a.UnixSeconds < b.UnixSeconds;
    public static bool operator >(HourId a, HourId b) => a.UnixSeconds > b.UnixSeconds;
    public static bool operator <=(HourId a, HourId b) => a.UnixSeconds <= b.UnixSeconds;
    public static bool operator >=(HourId a, HourId b) => a.UnixSeconds >= b.UnixSeconds;
    public static long operator -(HourId a, HourId b) => (a.UnixSeconds - b.UnixSeconds) / Seconds;

    public override string ToString() => $"{UnixSeconds} ({Utc:yyyy-MM-dd HH:00}Z)";
}

/// <summary>A CX item metadata path, e.g. <c>Metadata/Items/Currency/CurrencyModValues</c>.</summary>
public readonly record struct ItemPath(string Value)
{
    private const string Prefix = "Metadata/Items/";

    /// <summary>First path segment after <c>Metadata/Items/</c> (Currency, SoulCores, Gems, ...).</summary>
    public string Category
    {
        get
        {
            var rest = Value.StartsWith(Prefix, StringComparison.Ordinal) ? Value[Prefix.Length..] : Value;
            var slash = rest.IndexOf('/');
            return slash > 0 ? rest[..slash] : "Other";
        }
    }

    /// <summary>Last path segment; a readable fallback when no display name is mapped.</summary>
    public string Leaf => Value[(Value.LastIndexOf('/') + 1)..];

    /// <summary>Readable fallback name from the leaf: <c>CurrencyGreaterEssenceMana</c> → "Greater Essence Mana".</summary>
    public string Humanized
    {
        get
        {
            var leaf = Leaf;
            if (leaf.StartsWith("Currency", StringComparison.Ordinal) && leaf.Length > 8 && char.IsUpper(leaf[8])) leaf = leaf[8..];
            var sb = new System.Text.StringBuilder(leaf.Length + 8);
            for (var i = 0; i < leaf.Length; i++)
            {
                var ch = leaf[i];
                if (i > 0 && ((char.IsUpper(ch) && !char.IsUpper(leaf[i - 1])) || (char.IsDigit(ch) && !char.IsDigit(leaf[i - 1])))) sb.Append(' ');
                sb.Append(ch);
            }
            return sb.ToString();
        }
    }

    public override string ToString() => Value;
}

/// <summary>League age in hours since the league's first hour.</summary>
public readonly record struct LeagueAge(long Hours)
{
    public double Days => Hours / 24.0;
}

/// <summary>The three anchor currencies. The only item ids allowed to be hardcoded.</summary>
public static class Anchors
{
    public static readonly ItemPath Divine = new("Metadata/Items/Currency/CurrencyModValues");
    public static readonly ItemPath Exalted = new("Metadata/Items/Currency/CurrencyAddModToRare");
    public static readonly ItemPath Chaos = new("Metadata/Items/Currency/CurrencyRerollRare");

    public static string? NameOf(ItemPath path) =>
        path == Divine ? "Divine Orb" : path == Exalted ? "Exalted Orb" : path == Chaos ? "Chaos Orb" : null;

    /// <summary>
    /// Quote priority for canonical orientation. Lower wins the quote side:
    /// Exalted (0) &gt; Chaos (1) &gt; Divine (2) &gt; any other item (3).
    /// So Divine|Exalted is "Divine priced in Exalted", Chaos|Divine is "Divine priced in Chaos",
    /// and any non-anchor item is priced in the anchor it trades against.
    /// </summary>
    public static int QuotePriority(ItemPath path) =>
        path == Exalted ? 0 : path == Chaos ? 1 : path == Divine ? 2 : 3;
}
