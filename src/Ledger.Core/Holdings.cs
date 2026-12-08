using System.Globalization;
using System.Text.RegularExpressions;

namespace Ledger.Core;

public sealed record ParsedHolding(int ItemId, string Name, double Qty, string Source);

public sealed record HoldingsParse(IReadOnlyList<ParsedHolding> Items, IReadOnlyList<string> Unknown);

/// <summary>
/// Turns free text into holdings: "divine 12, exalted 340, omen of light 1", "12x Divine Orb", one item per line
/// ("Divine Orb: 12"), or a pasted in-game item (Ctrl+C) with its "Stack Size: 7/20" line. Names match the game's
/// item names, with short forms (div, ex, chaos, alch, …) and unique prefixes allowed.
/// </summary>
public static partial class HoldingsParser
{
    private static readonly Dictionary<string, string> Aliases = new(StringComparer.OrdinalIgnoreCase)
    {
        ["div"] = "Divine Orb", ["divs"] = "Divine Orb", ["divine"] = "Divine Orb", ["divines"] = "Divine Orb",
        ["ex"] = "Exalted Orb", ["exa"] = "Exalted Orb", ["exalt"] = "Exalted Orb", ["exalts"] = "Exalted Orb", ["exalted"] = "Exalted Orb",
        ["c"] = "Chaos Orb", ["chaos"] = "Chaos Orb", ["alch"] = "Orb of Alchemy", ["alchemy"] = "Orb of Alchemy",
        ["regal"] = "Regal Orb", ["vaal"] = "Vaal Orb", ["annul"] = "Orb of Annulment", ["mirror"] = "Mirror of Kalandra",
        ["gcp"] = "Gemcutter's Prism", ["jew"] = "Jeweller's Orb",
    };

    public static HoldingsParse Parse(string text, IReadOnlyList<(int Id, string Name)> items)
    {
        if (PastedItem(text) is { } pasted)
        {
            var hit = Match(pasted.name, items);
            return hit is null
                ? new([], [pasted.name])
                : new([new(hit.Value.Id, hit.Value.Name, pasted.qty, pasted.name)], []);
        }

        var result = new Dictionary<int, ParsedHolding>();
        var unknown = new List<string>();
        foreach (var raw in SplitEntries(text))
        {
            var entry = raw.Trim().Trim('-', '*', '•').Trim();
            if (entry.Length == 0) continue;
            if (!TryQtyName(entry, out var qty, out var name))
            {
                unknown.Add(entry);
                continue;
            }
            var hit = Match(name, items);
            if (hit is null) { unknown.Add(entry); continue; }
            // The same item twice adds up (two stash tabs).
            result[hit.Value.Id] = result.TryGetValue(hit.Value.Id, out var prev)
                ? prev with { Qty = prev.Qty + qty, Source = prev.Source + "; " + entry }
                : new ParsedHolding(hit.Value.Id, hit.Value.Name, qty, entry);
        }
        return new(result.Values.ToList(), unknown);
    }

    /// <summary>Entries are separated by commas, semicolons or new lines; "a 1 b 2" (Telegram style) is split too.</summary>
    private static IEnumerable<string> SplitEntries(string text)
    {
        foreach (var part in text.Split([',', ';', '\n', '\r'], StringSplitOptions.RemoveEmptyEntries))
        {
            // "divine 12 exalted 340 "omen of light" 1": a number followed by a word starts a new entry.
            // Only for name-first text: "12 Divine Orb" must stay one entry.
            var trimmed = part.Trim();
            var pieces = trimmed.Length > 0 && (char.IsLetter(trimmed[0]) || trimmed[0] == '"') ? InlineSplit().Split(trimmed) : [trimmed];
            foreach (var p in pieces) yield return p.Replace("\"", "");
        }
    }

    private static bool TryQtyName(string entry, out double qty, out string name)
    {
        var m = QtyFirst().Match(entry);
        if (!m.Success) m = QtyLast().Match(entry);
        if (m.Success && ParseQty(m.Groups["q"].Value) is { } q)
        {
            qty = q;
            name = m.Groups["n"].Value.Trim().TrimEnd(':', '=').Trim();
            return name.Length > 0;
        }
        qty = 0;
        name = "";
        return false;
    }

    private static double? ParseQty(string s)
    {
        s = s.Trim().ToLowerInvariant().Replace("_", "");
        var mult = 1.0;
        if (s.EndsWith('k')) { mult = 1_000; s = s[..^1]; }
        else if (s.EndsWith('m')) { mult = 1_000_000; s = s[..^1]; }
        return double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && v >= 0 ? v * mult : null;
    }

    public static (int Id, string Name)? Match(string name, IReadOnlyList<(int Id, string Name)> items)
    {
        var n = Normalize(name);
        if (n.Length == 0) return null;
        if (Aliases.TryGetValue(n, out var alias)) n = Normalize(alias);
        var norm = items.Select(i => (i, key: Normalize(i.Name))).ToList();

        var exact = norm.Where(x => x.key == n).Select(x => x.i).ToList();
        if (exact.Count >= 1) return exact[0];
        // Plurals and dropped "orb": "divines" → "divine", "exalted" → "exalted orb".
        var singular = n.EndsWith('s') ? n[..^1] : n;
        foreach (var candidate in new[] { singular, n + " orb", singular + " orb", "orb of " + singular })
        {
            var hit = norm.Where(x => x.key == candidate).Select(x => x.i).ToList();
            if (hit.Count == 1) return hit[0];
        }
        var prefix = norm.Where(x => x.key.StartsWith(n, StringComparison.Ordinal)).Select(x => x.i).ToList();
        if (prefix.Count == 1) return prefix[0];
        var words = n.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var all = norm.Where(x => words.All(w => x.key.Contains(w, StringComparison.Ordinal))).Select(x => x.i).ToList();
        if (all.Count == 1) return all[0];
        // Several candidates: the shortest name is the base item ("Exalted Orb" over "Greater Exalted Orb").
        var pool = prefix.Count > 0 ? prefix : all;
        return pool.Count > 0 && pool.Count <= 4 ? pool.MinBy(x => x.Name.Length) : null;
    }

    private static string Normalize(string s) =>
        Spaces().Replace(s.ToLowerInvariant().Replace("’", "'").Replace("\"", "").Trim(), " ");

    /// <summary>An item copied from the game (Ctrl+C): "Item Class: …", "Rarity: …", name lines, "Stack Size: n/m".</summary>
    public static (string name, double qty)? PastedItem(string text)
    {
        if (!text.Contains("Rarity:", StringComparison.Ordinal)) return null;
        var item = ItemText.Parse(text);
        return item is null ? null : (item.LookupName, item.StackSize ?? 1);
    }

    [GeneratedRegex(@"(?<=\d[kKmM]?)\s+(?=[A-Za-z""'])")]
    private static partial Regex InlineSplit();
    [GeneratedRegex(@"^(?<q>\d[\d_.]*[kKmM]?)\s*[x×]?\s+(?<n>.+)$")]
    private static partial Regex QtyFirst();
    [GeneratedRegex(@"^(?<n>.+?)\s*[:=x×]?\s*(?<q>\d[\d_.]*[kKmM]?)$")]
    private static partial Regex QtyLast();
    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();
}

/// <summary>An item as the game copies it to the clipboard (Ctrl+C, or Ctrl+Alt+C for the advanced text): the header
/// fields, the properties that change what it is (gem level, waystone tier, quality, sockets) and its modifier lines.</summary>
public sealed partial record ItemText(string? ItemClass, string Rarity, string Name, string? BaseType, double? StackSize, int? ItemLevel, bool Corrupted)
{
    /// <summary>An uncut gem's level ("Level: 19"); the exchange lists each level as its own item.</summary>
    public int? GemLevel { get; init; }
    /// <summary>A waystone's tier ("Waystone Tier: 15", or "(Tier 15)" in its name).</summary>
    public int? WaystoneTier { get; init; }
    public int? Quality { get; init; }
    public int Sockets { get; init; }
    public bool Unidentified { get; init; }
    /// <summary>Modifier lines (implicit, explicit, rune, enchant), with the "(implicit)"-style tags and the advanced
    /// text's roll ranges removed: "+78 to maximum Life".</summary>
    public IReadOnlyList<string> Mods { get; init; } = [];
    /// <summary>The explicit modifier lines only (no implicit, rune, enchant or augment lines), cleaned like <see cref="Mods"/>:
    /// the lines that have tiers.</summary>
    public IReadOnlyList<string> Explicits { get; init; } = [];
    /// <summary>The stack's maximum size ("Stack Size: 7/20" → 20), or null.</summary>
    public double? MaxStack { get; init; }
    /// <summary>Explicit modifiers read against the base's tier ladders; empty until the caller fills it from the game data
    /// (<see cref="Analytics.ModTiers.Read"/>).</summary>
    public IReadOnlyList<Analytics.ModRoll> Rolls { get; init; } = [];
    /// <summary>"Key: value" property lines below the name ("Item Quantity" → "+38%"), first occurrence wins.</summary>
    public IReadOnlyDictionary<string, string> Properties { get; init; } = new Dictionary<string, string>();

    /// <summary>The first number in a property's value, or null.</summary>
    public int? PropertyInt(string key) =>
        Properties.TryGetValue(key, out var v) && FirstInt().Match(v) is { Success: true } m ? int.Parse(m.Value, CultureInfo.InvariantCulture) : null;

    /// <summary>The exchange's name for it: "Uncut Skill Gem (Level 19)" for a pasted level-19 uncut gem, else the name.</summary>
    public string LookupName =>
        GemLevel is { } l && Name.StartsWith("Uncut ", StringComparison.OrdinalIgnoreCase) && !Name.Contains("(Level", StringComparison.OrdinalIgnoreCase)
            ? $"{Name} (Level {l})" : Name;

    public static ItemText? Parse(string text)
    {
        var lines = text.Replace("\r", "").Split('\n').Select(l => l.Trim()).ToList();
        var rarityAt = lines.FindIndex(l => l.StartsWith("Rarity:", StringComparison.Ordinal));
        if (rarityAt < 0) return null;
        var rarity = lines[rarityAt]["Rarity:".Length..].Trim();
        var itemClass = lines.FirstOrDefault(l => l.StartsWith("Item Class:", StringComparison.Ordinal))?["Item Class:".Length..].Trim();
        var names = lines.Skip(rarityAt + 1).TakeWhile(l => !l.StartsWith("---", StringComparison.Ordinal) && l.Length > 0).ToList();
        if (names.Count == 0) return null;
        double? stack = null, maxStack = null;
        var stackLine = lines.FirstOrDefault(l => l.StartsWith("Stack Size:", StringComparison.Ordinal));
        if (stackLine is not null)
        {
            var v = stackLine["Stack Size:".Length..].Split('/')[0].Trim().Replace(",", "").Replace(" ", "").Replace("\u00a0", "");
            if (double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var s)) stack = s;
            var parts = stackLine["Stack Size:".Length..].Split('/');
            if (parts.Length > 1 && double.TryParse(parts[1].Trim().Replace(",", "").Replace(" ", "").Replace("\u00a0", ""), NumberStyles.Float, CultureInfo.InvariantCulture, out var mx)) maxStack = mx;
        }
        var ilvl = IntAfter(lines, "Item Level:");
        var corrupted = lines.Any(l => l == "Corrupted");
        var body = lines.Skip(rarityAt + 1 + names.Count).ToList();
        // Uniques and rares have a name line and a base-type line; normal/magic/currency have one line.
        var item = names.Count >= 2
            ? new ItemText(itemClass, rarity, names[0], names[1], stack, ilvl, corrupted)
            : new ItemText(itemClass, rarity, names[0], null, stack, ilvl, corrupted);
        var isGem = itemClass?.Contains("Gem", StringComparison.OrdinalIgnoreCase) == true || names[0].StartsWith("Uncut ", StringComparison.OrdinalIgnoreCase);
        var tier = IntAfter(lines, "Waystone Tier:") ?? (TierInName().Match(names[0]) is { Success: true } tm ? int.Parse(tm.Groups[1].Value, CultureInfo.InvariantCulture) : null);
        var sockets = lines.FirstOrDefault(l => l.StartsWith("Sockets:", StringComparison.Ordinal)) is { } sl
            ? sl["Sockets:".Length..].Split(' ', StringSplitOptions.RemoveEmptyEntries).Length : 0;
        return item with
        {
            GemLevel = isGem ? IntAfter(body, "Level:") : null,
            WaystoneTier = tier,
            Quality = lines.FirstOrDefault(l => l.StartsWith("Quality:", StringComparison.Ordinal)) is { } q && FirstInt().Match(q) is { Success: true } qm
                ? int.Parse(qm.Value, CultureInfo.InvariantCulture) : null,
            Sockets = sockets,
            Unidentified = lines.Any(l => l == "Unidentified"),
            Mods = body.Where(IsMod).Select(CleanMod).ToList(),
            Explicits = body.Where(l => IsMod(l) && !NotExplicit().IsMatch(l)).Select(CleanMod).ToList(),
            MaxStack = maxStack,
            Properties = body.Where(l => l.Contains(": ", StringComparison.Ordinal) && !l.StartsWith('{'))
                .Select(l => (k: l[..l.IndexOf(": ", StringComparison.Ordinal)].Trim(), v: l[(l.IndexOf(": ", StringComparison.Ordinal) + 2)..].Trim()))
                .GroupBy(x => x.k, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First().v, StringComparer.OrdinalIgnoreCase),
        };
    }

    private static int? IntAfter(IEnumerable<string> lines, string prefix) =>
        lines.FirstOrDefault(l => l.StartsWith(prefix, StringComparison.Ordinal)) is { } line && FirstInt().Match(line[prefix.Length..]) is { Success: true } m
            ? int.Parse(m.Value, CultureInfo.InvariantCulture) : null;

    /// <summary>A modifier line: it has a number and is not a "Property: value" line, a separator or an advanced-text header.</summary>
    private static bool IsMod(string l) =>
        l.Length > 0 && !l.StartsWith("---", StringComparison.Ordinal) && !l.StartsWith('{') && !l.Contains(": ", StringComparison.Ordinal)
        && !l.EndsWith(':') && l.Any(char.IsDigit);

    private static string CleanMod(string l) => Spaces().Replace(RollRange().Replace(ModTag().Replace(l, ""), ""), " ").Trim();

    [GeneratedRegex(@"\(Tier (\d+)\)")]
    private static partial Regex TierInName();
    [GeneratedRegex(@"\d+")]
    private static partial Regex FirstInt();
    [GeneratedRegex(@"\s*\((implicit|rune|enchant|crafted|desecrated|fractured|augmented|unmet)\)", RegexOptions.IgnoreCase)]
    private static partial Regex ModTag();
    [GeneratedRegex(@"\(\d+(\.\d+)?-\d+(\.\d+)?\)")]
    private static partial Regex RollRange();
    [GeneratedRegex(@"\((implicit|rune|enchant|augmented)\)", RegexOptions.IgnoreCase)]
    private static partial Regex NotExplicit();
    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();
}
