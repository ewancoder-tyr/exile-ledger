namespace Ledger.Core.Analytics;

/// <summary>A non-unique base type crafters look for. No documented API prices PoE2 bases or rares (poe.ninja's base
/// types are PoE1 only, and the trade site is off limits), so this is a hand-kept reference, not a price feed.</summary>
/// <param name="MinItemLevel">Item level from which it is wanted (top modifier tiers need a high item level); null = any.</param>
/// <param name="Verdict"><see cref="Decision.Sell"/>: list it; <see cref="Decision.Check"/>: worth a look on the trade site.</param>
/// <param name="Confidence">high / medium / low: how sure the sources are. Low entries are guesses to verify.</param>
public sealed record BaseRef(string BaseType, string ItemClass, int? MinItemLevel, Decision Verdict, string Why, string Confidence, string Source);

/// <summary>A rule of thumb for rares, magic items and other non-unique drops.</summary>
public sealed record LootRule(string AppliesTo, string Rule, Decision Verdict, string Confidence, string Source);

/// <summary>
/// Non-unique items: keep, sell to players, or vendor. Everything here is a static reference, refreshed by hand from
/// community sources and patch notes (docs/data-sources.md); VERIFY entries after each patch.
/// </summary>
public static class NonUnique
{
    public static IReadOnlyList<BaseRef> Bases { get; } = NonUniqueData.Bases;
    public static IReadOnlyList<LootRule> Rules { get; } = NonUniqueData.Rules;

    /// <summary>The reference entry for a base at an item level, or null when crafters do not look for it.</summary>
    /// <param name="baseType">The base type line, or for magic and normal items the whole name ("Superior Ruby Ring",
    /// "Glowing Ruby Ring of the Whale"): the longest known base inside it counts.</param>
    public static BaseRef? Match(string? baseType, int? itemLevel) =>
        Known(baseType).FirstOrDefault(x => x.MinItemLevel is null || itemLevel is null || itemLevel >= x.MinItemLevel);

    private static IEnumerable<BaseRef> Known(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return [];
        var t = text.Trim();
        var exact = Bases.Where(x => string.Equals(x.BaseType, t, StringComparison.OrdinalIgnoreCase)).ToList();
        if (exact.Count > 0) return exact;
        var inside = Bases.Where(x => ContainsWord(t, x.BaseType)).ToList();
        if (inside.Count == 0) return [];
        var longest = inside.Max(x => x.BaseType.Length);
        return inside.Where(x => x.BaseType.Length == longest);
    }

    private static bool ContainsWord(string text, string phrase)
    {
        var i = text.IndexOf(phrase, StringComparison.OrdinalIgnoreCase);
        return i >= 0 && (i == 0 || text[i - 1] == ' ') && (i + phrase.Length == text.Length || text[i + phrase.Length] == ' ');
    }

    /// <summary>The verdict for a non-unique drop: a wanted base is listed or checked; anything else is vendored unless its
    /// modifiers look great (which this tool cannot judge).</summary>
    public static (Decision Decision, string Reason) Verdict(string rarity, string? baseType, int? itemLevel)
    {
        var hit = Match(baseType, itemLevel);
        if (hit is not null)
        {
            if (Loc.IsRu)
            {
                var ilvlRu = hit.MinItemLevel is { } mr ? $" с уровня предмета {mr}" : "";
                var whatRu = hit.Verdict == Decision.Sell ? "крафтеры покупают эту базу" : "эта база может чего-то стоить";
                return (hit.Verdict, $"{hit.BaseType}{ilvlRu}: {whatRu} ({Tr(hit.Why)}). {(rarity == "Rare" ? "Свойства могут добавить цены. " : "")}Проверьте цену на сайте торговли; уверенность: {ConfidenceText(hit.Confidence)}.");
            }
            var ilvl = hit.MinItemLevel is { } m ? $" at item level {m}+" : "";
            var what = hit.Verdict == Decision.Sell ? "crafters buy this base" : "this base can be worth something";
            return (hit.Verdict, $"{hit.BaseType}{ilvl}: {what} ({hit.Why}). {(rarity == "Rare" ? "Its modifiers may add more. " : "")}Check the trade site for a price; confidence {hit.Confidence}.");
        }
        var nearMiss = Known(baseType).MaxBy(x => x.MinItemLevel ?? 0);
        if (nearMiss is not null)
            return (Decision.Vendor, Loc.T($"{nearMiss.BaseType} is only wanted at item level {nearMiss.MinItemLevel}+ (this one is {itemLevel}). Vendor it unless the modifiers look great.",
                $"{nearMiss.BaseType} нужна только с уровня предмета {nearMiss.MinItemLevel} (у этой {itemLevel}). Продайте торговцу, если свойства не выглядят отлично."));
        return rarity == "Rare"
            ? (Decision.Vendor, Loc.T("Not a base crafters look for. Rares are priced by their modifiers: vendor it unless they look great for your build (see the rules on the Decide page).",
                "Крафтеры такую базу не ищут. Цена редкого — в его свойствах: продайте торговцу, если они не выглядят отлично для вашего билда (см. правила на странице «Решить»)."))
            : (Decision.Vendor, Loc.T("Not a base crafters look for: vendor it.", "Крафтеры такую базу не ищут: продайте торговцу."));
    }

    /// <summary>A hand-kept English text (a base note, rule target or rule) in the current language; English when no
    /// translation is kept.</summary>
    public static string Tr(string en) => Loc.IsRu && NonUniqueData.Ru.TryGetValue(en, out var ru) ? ru : en;

    /// <summary>"high", "medium" or "low" as a word for a sentence in the current language.</summary>
    public static string ConfidenceText(string confidence) => !Loc.IsRu ? confidence : confidence switch
    {
        "high" => "высокая",
        "medium" => "средняя",
        "low" => "низкая",
        _ => confidence,
    };
}
