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
        return item is null ? null : (item.Name, item.StackSize ?? 1);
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

/// <summary>An item as the game copies it to the clipboard (Ctrl+C). Only the header fields are parsed.</summary>
public sealed record ItemText(string? ItemClass, string Rarity, string Name, string? BaseType, double? StackSize, int? ItemLevel, bool Corrupted)
{
    public static ItemText? Parse(string text)
    {
        var lines = text.Replace("\r", "").Split('\n').Select(l => l.Trim()).ToList();
        var rarityAt = lines.FindIndex(l => l.StartsWith("Rarity:", StringComparison.Ordinal));
        if (rarityAt < 0) return null;
        var rarity = lines[rarityAt]["Rarity:".Length..].Trim();
        var itemClass = lines.FirstOrDefault(l => l.StartsWith("Item Class:", StringComparison.Ordinal))?["Item Class:".Length..].Trim();
        var names = lines.Skip(rarityAt + 1).TakeWhile(l => !l.StartsWith("---", StringComparison.Ordinal) && l.Length > 0).ToList();
        if (names.Count == 0) return null;
        double? stack = null;
        var stackLine = lines.FirstOrDefault(l => l.StartsWith("Stack Size:", StringComparison.Ordinal));
        if (stackLine is not null)
        {
            var v = stackLine["Stack Size:".Length..].Split('/')[0].Trim().Replace(",", "").Replace(" ", "").Replace(" ", "");
            if (double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var s)) stack = s;
        }
        int? ilvl = null;
        var ilvlLine = lines.FirstOrDefault(l => l.StartsWith("Item Level:", StringComparison.Ordinal));
        if (ilvlLine is not null && int.TryParse(ilvlLine["Item Level:".Length..].Trim(), out var il)) ilvl = il;
        var corrupted = lines.Any(l => l == "Corrupted");
        // Uniques and rares have a name line and a base-type line; normal/magic/currency have one line.
        return names.Count >= 2
            ? new ItemText(itemClass, rarity, names[0], names[1], stack, ilvl, corrupted)
            : new ItemText(itemClass, rarity, names[0], null, stack, ilvl, corrupted);
    }
}
