using System.Globalization;
using System.Text.RegularExpressions;

namespace Ledger.Core.Analytics;

/// <summary>One tier of a modifier ladder: the item level it needs and its roll range (first number of the line).</summary>
public sealed record ModTierStep(int Level, double Min, double Max);

/// <summary>All tiers of one modifier line on one kind of base, best (highest level) first. <paramref name="Shape"/> is the
/// line with every number replaced by <c>#</c> ("+# to maximum Life"); <paramref name="Gen"/> is prefix or suffix;
/// <paramref name="Hybrid"/>: one line of a two-stat modifier.</summary>
public sealed record ModLadder(string Shape, string Gen, IReadOnlyList<ModTierStep> Steps, bool Hybrid = false);

/// <summary>
/// The modifier ladders of every equipment base, from the game-data export (repoe-fork <c>mods.json</c> and
/// <c>mods_by_base.json</c>; built by <c>GameDataSync</c>). <paramref name="Bases"/> maps a base name to its set of
/// ladders; sets are shared by every base with the same tags.
/// </summary>
public sealed record ModTierData(IReadOnlyDictionary<string, int> Bases, IReadOnlyList<IReadOnlyList<int>> Sets, IReadOnlyList<ModLadder> Ladders)
{
    public static readonly ModTierData Empty = new(new Dictionary<string, int>(), [], []);
}

/// <summary>A modifier line read against its ladder: tier 1 is the best tier the base can roll, <paramref name="Of"/> tiers in all.</summary>
public sealed record ModRoll(string Line, string Gen, int Tier, int Of, double Value)
{
    /// <summary>Near the top: one of the two best tiers (the best of a short ladder).</summary>
    public bool Strong => Tier <= (Of >= 3 ? 2 : 1);
    /// <summary>A solid roll: within the top third of the ladder, and never worse than tier 3 on short ladders.</summary>
    public bool Good => Tier <= Math.Max(3, (int)Math.Ceiling(Of / 3.0));
    public string Label => $"T{Tier}/{Of}";
}

/// <summary>
/// Reads modifier tiers the way the overlay tools show them (T1 = best). Pure: the ladders come in as
/// <see cref="ModTierData"/>. A line matches a ladder by its shape (numbers replaced by #) and its tier by its first number.
/// Lines from hybrid modifiers (two stats) are matched against the hybrid ladders only when no single-stat ladder fits.
/// </summary>
public static partial class ModTiers
{
    /// <summary>The base's ladder set: the exact base type, else the longest known base name inside the base-type line (or the name of a magic or normal item).</summary>
    public static IReadOnlyList<ModLadder>? LaddersFor(ModTierData data, string? baseType, string name)
    {
        int set;
        if (baseType is not null && data.Bases.TryGetValue(baseType.Trim(), out set)) return Resolve(data, set);
        if (data.Bases.TryGetValue(name.Trim(), out set)) return Resolve(data, set);
        // Magic items carry affixes around the base ("Glowing Ruby Ring of the Whale"); some rares a prefix ("Expert …").
        var text = baseType ?? name;
        string? best = null;
        foreach (var b in data.Bases.Keys)
            if (b.Length > (best?.Length ?? 0) && ContainsWord(text, b)) best = b;
        return best is not null ? Resolve(data, data.Bases[best]) : null;
    }

    private static IReadOnlyList<ModLadder> Resolve(ModTierData data, int set) => data.Sets[set].Select(i => data.Ladders[i]).ToList();

    public static IReadOnlyList<ModRoll> Read(ModTierData data, ItemText item)
    {
        if (data.Ladders.Count == 0 || item.Explicits.Count == 0) return [];
        var ladders = LaddersFor(data, item.BaseType, item.Name);
        if (ladders is null) return [];
        var byShape = ladders.ToLookup(l => l.Shape);
        var rolls = new List<ModRoll>();
        foreach (var line in item.Explicits)
        {
            var num = Number().Match(line);
            if (!num.Success) continue;
            var value = double.Parse(num.Value, CultureInfo.InvariantCulture);
            var candidates = byShape[Shape(line)].OrderBy(l => l.Hybrid).ToList();
            if (candidates.Count == 0) continue;
            // Prefer a ladder that contains the value; then the plain (non-hybrid) ladders.
            var ladder = candidates.FirstOrDefault(l => l.Steps.Any(s => value >= s.Min && value <= s.Max)) ?? candidates[0];
            rolls.Add(new ModRoll(line, ladder.Gen, TierOf(ladder, value), ladder.Steps.Count, value));
        }
        return rolls;
    }

    /// <summary>1-based tier from the top: the step whose range holds the value, else the best step it reaches.</summary>
    public static int TierOf(ModLadder ladder, double value)
    {
        for (var i = 0; i < ladder.Steps.Count; i++)
            if (value >= ladder.Steps[i].Min && value <= ladder.Steps[i].Max) return i + 1;
        for (var i = 0; i < ladder.Steps.Count; i++)
            if (value >= ladder.Steps[i].Min) return i + 1;
        return ladder.Steps.Count;
    }

    /// <summary>A pasted line or a template line with every number or "(a-b)" range replaced by #.</summary>
    public static string Shape(string line) =>
        Spaces().Replace(Number().Replace(Range().Replace(line, "#"), "#"), " ").Trim();

    /// <summary>The first roll range of a template line ("+(42-49) to maximum Life" → 42..49), or its first fixed number.</summary>
    public static (double Min, double Max)? FirstRange(string template)
    {
        var r = Range().Match(template);
        if (r.Success) return (double.Parse(r.Groups["a"].Value, CultureInfo.InvariantCulture), double.Parse(r.Groups["b"].Value, CultureInfo.InvariantCulture));
        var n = Number().Match(template);
        if (!n.Success) return null;
        var v = double.Parse(n.Value, CultureInfo.InvariantCulture);
        return (v, v);
    }

    /// <summary>Game text markup "[Life|Life]" or "[Spirit]" → its display text.</summary>
    public static string StripMarkup(string text) => Markup().Replace(text, m => m.Groups["d"].Value);

    private static bool ContainsWord(string text, string phrase)
    {
        var i = text.IndexOf(phrase, StringComparison.OrdinalIgnoreCase);
        return i >= 0 && (i == 0 || text[i - 1] == ' ') && (i + phrase.Length == text.Length || text[i + phrase.Length] == ' ');
    }

    [GeneratedRegex(@"\((?<a>-?\d+(\.\d+)?)-(?<b>-?\d+(\.\d+)?)\)")]
    private static partial Regex Range();
    [GeneratedRegex(@"\d+(\.\d+)?")]
    private static partial Regex Number();
    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();
    [GeneratedRegex(@"\[(?:[^|\]]*\|)?(?<d>[^\]]*)\]")]
    private static partial Regex Markup();
}
