namespace Ledger.Core.Analytics;

/// <summary>Stash search strings for the in-game search box, which takes a quoted regular expression of at most
/// <see cref="MaxLength"/> characters. <paramref name="Strings"/> together highlight every target;
/// <paramref name="AlsoMatches"/> are other known items a fragment cannot avoid (a name inside a longer name).</summary>
public sealed record StashSearchResult(IReadOnlyList<string> Strings, IReadOnlyList<string> Covered, IReadOnlyList<string> AlsoMatches);

/// <summary>
/// Builds stash-search text like Scalpel's regex tool (powered by poe.re) does, for the items a verdict names: each
/// target gets the shortest fragment of its name that no other known item name contains, and fragments are packed
/// into as few strings as fit. The player pastes the text; nothing is typed into the game for them.
/// </summary>
public static class StashSearch
{
    /// <summary>The search box's limit, quotes included (as in PoE1; poe.re assumes the same for PoE2).</summary>
    public const int MaxLength = 250;

    /// <summary>Text on many items besides their names (properties, requirements, stack and usage lines): fragments avoid it,
    /// since the stash search matches every line of an item, not just its name.</summary>
    public static readonly IReadOnlyList<string> CommonText =
    [
        "Stack Size", "Item Level", "Requires Level", "Quality", "Rarity: Currency", "Rarity: Unique", "Rarity: Rare", "Rarity: Magic", "Rarity: Normal",
        "Corrupted", "Unidentified", "Mirrored", "Sockets", "Energy Shield", "Armour", "Evasion Rating", "Physical Damage", "Elemental Damage",
        "Critical Hit Chance", "Attacks per Second", "Spirit", "Strength", "Dexterity", "Intelligence", "Right click this item then left click",
        "Shift click to unstack", "Place into an allocated", "Can be used in the Currency Exchange", "Item Class: Stackable Currency",
        "Waystone Tier", "Charm Slots", "Life Recovery", "Mana Recovery", "Limit", "Radius", "Duration", "Reforges", "Augments", "Upgrades",
        "Removes", "Adds", "Grants", "Travel to this Map", "Combine", "Socket", "maximum", "increased", "reduced", "additional",
    ];

    /// <summary>Fragments longer than this are not searched for; the whole name is used instead.</summary>
    private const int MaxFragment = 14;

    public static StashSearchResult Build(IEnumerable<string> targets, IEnumerable<string> known)
    {
        var want = targets.Select(Norm).Where(n => n.Length > 0).Distinct().OrderBy(n => n, StringComparer.Ordinal).ToList();
        var wantSet = want.ToHashSet();
        var others = known.Select(Norm).Where(n => n.Length > 0 && !wantSet.Contains(n)).Distinct().ToList();
        var tokens = new List<string>();
        var also = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var name in want)
        {
            var token = Shortest(name, others) ?? Safe(name);
            if (token.Length == 0) continue;
            tokens.Add(token);
            foreach (var o in others.Where(o => o.Contains(token, StringComparison.Ordinal))) also.Add(o);
        }
        // A fragment that contains another fragment is redundant.
        tokens = tokens.Distinct().Where(t => !tokens.Any(u => u != t && t.Contains(u, StringComparison.Ordinal))).ToList();
        var strings = new List<string>();
        var current = new List<string>();
        foreach (var t in tokens.OrderBy(t => t.Length))
        {
            var candidate = Quote(current.Append(t));
            if (candidate.Length > MaxLength && current.Count > 0)
            {
                strings.Add(Quote(current));
                current = [];
            }
            current.Add(t);
        }
        if (current.Count > 0) strings.Add(Quote(current));
        return new(strings, want, also.ToList());
    }

    /// <summary>The shortest fragment of <paramref name="name"/> (letters, spaces, apostrophes, hyphens) that no other name
    /// contains, earliest first; null when every fragment up to <see cref="MaxFragment"/> characters also appears elsewhere.</summary>
    public static string? Shortest(string name, IReadOnlyList<string> others)
    {
        for (var len = 3; len <= Math.Min(MaxFragment, name.Length); len++)
            for (var i = 0; i + len <= name.Length; i++)
            {
                var f = name.Substring(i, len);
                if (f[0] == ' ' || f[^1] == ' ' || !f.All(Allowed)) continue;
                if (!others.Any(o => o.Contains(f, StringComparison.Ordinal))) return f;
            }
        return null;
    }

    private static bool Allowed(char c) => c is >= 'a' and <= 'z' or ' ' or '\'' or '-';

    private static string Norm(string s) => s.Trim().ToLowerInvariant();

    /// <summary>The longest run of allowed characters in a name (drops "(", digits and other regex syntax).</summary>
    private static string Safe(string name) =>
        name.Split(c => !Allowed(c)).Select(x => x.Trim()).MaxBy(x => x.Length) ?? "";

    private static string Quote(IEnumerable<string> tokens) => "\"" + string.Join('|', tokens) + "\"";

    private static string[] Split(this string s, Func<char, bool> sep)
    {
        var parts = new List<string>();
        var start = 0;
        for (var i = 0; i <= s.Length; i++)
            if (i == s.Length || sep(s[i])) { parts.Add(s[start..i]); start = i + 1; }
        return parts.ToArray();
    }
}
