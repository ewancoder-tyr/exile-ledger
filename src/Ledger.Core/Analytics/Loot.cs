using System.Globalization;
using System.Text;

namespace Ledger.Core.Analytics;

public enum LootKind { Unique, Currency }

/// <summary>Vendor: worth less to players than the time to list it (items). LowValue: cheap currency, never vendored:
/// keep it for crafting or sell it in bulk.</summary>
public enum LootVerdict { SellToPlayers, Keep, LowValue, Vendor }

/// <summary>Something that can drop, with its current value.</summary>
/// <param name="DropLevel">Lowest area level it can drop in (base item drop level), when known.</param>
/// <param name="Listings">Listings behind a unique's price (poe.ninja); null for exchange-traded items.</param>
/// <param name="Change7d">Price change over the last week, when known.</param>
/// <param name="ExpectedMove">Lifecycle prior to the player's horizon (currency), when one exists.</param>
/// <param name="Corrupted">A corrupted variant of a unique: priced separately, never what drops off the ground.</param>
public sealed record LootCandidate(
    LootKind Kind, int? ItemId, string Name, string? BaseType, string Group, double ValueDiv,
    int? Listings, int? DropLevel, int? LevelRequired, double? Change7d, double? ExpectedMove, string? ExpectedHorizon, string? Icon,
    string? Key = null, bool Corrupted = false);

/// <param name="Source">Where it drops, for exchange items ("campaign, area level 35+", "endgame: Omens").</param>
public sealed record LootEntry(LootCandidate Item, LootVerdict Verdict, double ValueEx, string? Suspect, string Note, string? Source = null,
    double ValueOther = 0);

/// <summary>Where an exchange item can drop.</summary>
/// <param name="Campaign">It can drop in ordinary areas, including the campaign (subject to <paramref name="MinLevel"/>).</param>
/// <param name="MinLevel">Lowest area level, when the game data gives a real one.</param>
public sealed record DropSource(bool Campaign, int? MinLevel, string Label);

/// <summary>
/// Where exchange items drop. The game data's drop level is real for ordinary currency, gems, runes and essences, but
/// it is a placeholder (1) for most items that come from a league mechanic or a boss. So:
/// <list type="number">
/// <item>Categories that only come from an endgame mechanic or boss (<see cref="EndgameCategories"/>) are endgame,
/// whatever their drop level.</item>
/// <item>A drop level above 1 is trusted.</item>
/// <item>A drop level of 1 (or none) is trusted only for the few ordinary level-1 drops (<see cref="LevelOneDrops"/>);
/// any other level-1 item is treated as coming from a mechanic: "source unknown".</item>
/// </list>
/// VERIFY against the 1.0 patch notes (docs/domain.md): mechanics move into or out of the campaign between patches.
/// </summary>
public static class DropSources
{
    public static readonly IReadOnlySet<string> EndgameCategories = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "Fragments", "Omens", "Expedition", "Incursion", "Mushrunes", "Catalysts", "Lineage Gems", "Idols", "Vault Keys",
        "Abyssal Eyes", "Verisium", "Delirium", "Breach", "Ritual", "Abyss",
    };

    /// <summary>Ordinary drops whose level-1 drop level is real (name prefixes; "Uncut … (Level 1)" too).</summary>
    public static readonly IReadOnlyList<string> LevelOneDrops =
        ["Orb of Transmutation", "Orb of Augmentation", "Scroll of Wisdom", "Transmutation Shard", "Chance Shard"];

    public static DropSource Of(string category, string name, int? dropLevel)
    {
        if (EndgameCategories.Contains(category)) return new(false, dropLevel > 1 ? dropLevel : null, Loc.T($"endgame: {category}", $"эндгейм: {category}"));
        if (dropLevel is > 1 and var lvl) return new(true, lvl, Loc.T($"area level {lvl}+", $"уровень области {lvl}+"));
        var levelOne = LevelOneDrops.Any(n => name.StartsWith(n, StringComparison.OrdinalIgnoreCase))
                       || name.StartsWith("Uncut ", StringComparison.OrdinalIgnoreCase) && name.EndsWith("(Level 1)", StringComparison.OrdinalIgnoreCase);
        return levelOne ? new(true, 1, Loc.T("anywhere", "везде"))
            : new(false, null, Loc.T("a league mechanic or boss (source not in the game data)", "механика лиги или босс (источника нет в данных игры)"));
    }
}

/// <summary>
/// Loot advice: which drops are worth selling to other players (instead of vendoring them for gold), which to
/// keep, and which to ignore. Uniques come from poe.ninja's listing-based prices, currency from the exchange.
/// Item drops are filtered to what can drop near the character's level; currency is never level-filtered.
/// </summary>
public static class Loot
{
    /// <summary>A unique price backed by fewer listings than this is suspect (one seller asking a silly price).</summary>
    public const int MinListings = 5;
    /// <summary>A very high price needs more listings behind it: a handful of sellers asking a Mirror for a unique is
    /// usually price-fixing or a typo, not a market.</summary>
    public const double HighValueDiv = 500;
    public const int HighValueMinListings = 20;

    /// <summary>Why a unique's listing-based price is not trusted, or null.</summary>
    public static string? UniqueSuspect(int? listings, double value, double perDiv = 1) => listings switch
    {
        { } n when n < MinListings => Loc.T($"only {n} listing{(n == 1 ? "" : "s")}", $"всего {n} {Loc.Plural(n, "лот", "лота", "лотов")}"),
        { } n when n < HighValueMinListings && value >= HighValueDiv * perDiv => Loc.T($"{value:0} {Unit.Short} on only {n} listings", $"{value:0} {Unit.Short} всего на {n} {Loc.Plural(n, "лоте", "лотах", "лотах")}"),
        _ => null,
    };

    /// <summary>Currency expected to rise at least this much by the horizon is a "keep".</summary>
    public const double KeepMove = 0.25;

    /// <summary>The new league's own prices are used once it is this many hours old; before that its market is too
    /// thin, and past leagues' prices at the same league day stand in.</summary>
    public const double LiveAfterHours = 6;

    /// <summary>
    /// With a character level set, the list keeps only what can drop for that character: uniques up to the level plus
    /// slack, and exchange items that drop in ordinary areas up to that level (<see cref="DropSources"/>). Without a level
    /// (filter, price check) everything is kept.
    /// </summary>
    public static List<LootEntry> Classify(IEnumerable<LootCandidate> candidates, PlayerProfile profile, Rates rates)
    {
        var result = new List<LootEntry>();
        foreach (var c in candidates)
        {
            var source = c.Kind == LootKind.Currency ? DropSources.Of(c.Group, c.Name, c.DropLevel) : null;
            if (profile.CharacterLevel is { } lvl)
            {
                if (c.Kind == LootKind.Unique)
                {
                    // A unique drops from its own level, which the base's drop level understates ("Ring" is level 1); the
                    // level requirement is the better proxy, so take the higher of the two.
                    var dropAt = Math.Max(c.DropLevel ?? 0, c.LevelRequired ?? 0);
                    if (dropAt > lvl + PlayerProfile.LootLevelSlack) continue;
                }
                else if (source is { } s && (!s.Campaign || (s.MinLevel ?? 0) > lvl + PlayerProfile.LootLevelSlack)) continue;
            }
            var valueEx = Unit.ToEx(c.ValueDiv, rates);
            var suspect = c.Kind == LootKind.Unique ? UniqueSuspect(c.Listings, c.ValueDiv, Unit.PerDiv(rates)) : null;
            LootVerdict verdict;
            string note;
            if (c.Kind == LootKind.Currency && c.ExpectedMove is { } m && m >= KeepMove)
            {
                verdict = LootVerdict.Keep;
                note = Loc.T($"keep: usually {Pct(m)} by {c.ExpectedHorizon}", $"оставить: обычно {Pct(m)} к горизонту ({c.ExpectedHorizon})");
            }
            else if (valueEx >= profile.LootMinEx && suspect is null)
            {
                verdict = LootVerdict.SellToPlayers;
                note = c.Kind == LootKind.Unique
                    ? Loc.T($"list in your Merchant tab at ≈ {Price(c.ValueDiv, rates)}", $"выставьте во вкладке торговца (Merchant tab) за ≈ {Price(c.ValueDiv, rates)}")
                    : Loc.T($"sell on the Currency Exchange ≈ {Price(c.ValueDiv, rates)} each", $"продайте на бирже валют по ≈ {Price(c.ValueDiv, rates)} за штуку");
                if (c.Kind == LootKind.Currency && c.ExpectedMove is { } fall && fall <= -KeepMove)
                    note += Loc.T($"; sell soon, usually {Pct(fall)} by {c.ExpectedHorizon}", $"; продайте поскорее, обычно {Pct(fall)} к горизонту ({c.ExpectedHorizon})");
                else if (c.Change7d is { } ch && ch <= -0.3)
                    note += Loc.T($"; falling ({Pct(ch)} this week), sell soon", $"; дешевеет ({Pct(ch)} за неделю), продайте поскорее");
            }
            else if (c.Kind == LootKind.Currency)
            {
                verdict = LootVerdict.LowValue;
                note = Loc.T("low value each: keep for crafting or sell in bulk", "дёшево за штуку: оставьте для крафта или продайте оптом");
            }
            else
            {
                verdict = LootVerdict.Vendor;
                note = suspect is not null
                    ? Loc.T("price not trusted (too few listings): check the trade site by hand", "цене нельзя доверять (слишком мало лотов): проверьте сайт торговли вручную")
                    : Loc.T("vendor it", "продайте торговцу");
            }
            result.Add(new(c, verdict, valueEx, suspect, note, source?.Label, Unit.Other(c.ValueDiv, rates)));
        }
        return result.OrderBy(e => e.Verdict).ThenByDescending(e => e.Item.ValueDiv).ToList();
    }

    /// <summary>A value in the current unit as text: in Divines "2.5 Div" when worth a Divine or more, else "37 Ex"; in Exalted
    /// or Chaos always in that unit.</summary>
    public static string Price(double value, Rates rates)
    {
        static string N(double v, string big) => v.ToString(v >= 10 ? big : v >= 1 ? "0.#" : "0.##", CultureInfo.InvariantCulture);
        if (!Unit.IsDiv) return $"{N(value, "0")} {Unit.Short}";
        if (value >= 1 || rates.ExPerDiv is not > 0) return $"{value.ToString(value >= 100 ? "0" : "0.#", CultureInfo.InvariantCulture)} Div";
        var ex = value * rates.ExPerDiv.Value;
        return $"{ex.ToString(ex >= 10 ? "0" : "0.#", CultureInfo.InvariantCulture)} Ex";
    }

    private static string Pct(double v) => v.ToString("+0%;-0%;0%", CultureInfo.InvariantCulture);
}

/// <summary>
/// Generates the value layer of a loot filter: Show blocks that make drops worth selling stand out (beam, sound,
/// minimap icon), tiered by current value. Filters are first-match, so these blocks go in front of a regular base
/// filter (e.g. NeverSink's), which keeps doing all the hiding. Nothing here hides an item.
/// </summary>
public static class LootFilter
{
    /// <summary>A highlight tier. Sound, Effect and Icon null = none: the lowest tier is quiet (a coloured label only).</summary>
    public sealed record Tier(string Name, double MinDiv, int FontSize, string Text, string Border, string Background, int? Sound, string? Effect, string? Icon);

    /// <summary>
    /// Tiers for a character level. In the campaign (or with no level set) a drop worth a tenth of a Divine is a good
    /// find, so beams and sounds start there; once mapping, the bar rises with the loot. The lowest tier (anything
    /// above the sell threshold but below the beam tier) is quiet: a coloured label, no sound. The cheapest beam tier
    /// uses a temporary beam (only while it drops), so it does not clutter the screen.
    /// </summary>
    /// <param name="overrides">Hand-set lower bounds in Div for T1, T2 and T3 (Scalpel's economy-audit sliders); a null keeps
    /// the level's default. Kept in order: a lower tier never starts above the one over it.</param>
    public static Tier[] TiersFor(int? characterLevel, (double? T1, double? T2, double? T3) overrides = default, double perDiv = 1)
    {
        var (t1, t2, t3) = DefaultBounds(characterLevel, perDiv);
        t1 = Valid(overrides.T1) ?? t1;
        t2 = Math.Min(Valid(overrides.T2) ?? t2, t1);
        t3 = Math.Min(Valid(overrides.T3) ?? t3, t2);
        return
        [
            new("T1", t1, 45, "255 0 0 255", "255 0 0 255", "255 255 255 255", 6, "Red", "0 Red Star"),
            new("T2", t2, 42, "255 255 255 255", "255 255 255 255", "180 60 0 255", 1, "Orange", "1 Orange Diamond"),
            new("T3", t3, 40, "0 0 0 255", "255 200 0 255", "240 200 100 240", 2, "Yellow Temp", "2 Yellow Circle"),
            new("T4", 0, 36, "0 0 0 255", "0 0 0 255", "220 190 120 200", null, null, null),
        ];
    }

    /// <summary>The level's default lower bounds in Div for T1, T2 and T3.</summary>
    public static (double T1, double T2, double T3) DefaultBounds(int? characterLevel, double perDiv = 1)
    {
        var (t1, t2, t3) = characterLevel switch
        {
            null or < 65 => (2.0, 0.5, 0.1),
            < 80 => (5.0, 1.0, 0.2),
            _ => (5.0, 1.0, 0.5),
        };
        return perDiv == 1 ? (t1, t2, t3) : (Math.Round(t1 * perDiv), Math.Round(t2 * perDiv), Math.Round(t3 * perDiv));
    }

    private static double? Valid(double? v) => v is { } x && double.IsFinite(x) && x > 0 ? x : null;

    /// <summary>What lands in each tier: the sellable uniques (by base) and exchange items, most valuable first.</summary>
    public static IReadOnlyList<(Tier Tier, int Count, IReadOnlyList<string> Top)> Preview(IReadOnlyList<LootEntry> entries, Tier[] tiers)
    {
        var (bases, currency) = Highlighted(entries);
        var all = bases.Concat(currency).ToList();
        var result = new List<(Tier, int, IReadOnlyList<string>)>();
        for (var i = 0; i < tiers.Length; i++)
        {
            var upper = i == 0 ? double.MaxValue : tiers[i - 1].MinDiv;
            var inTier = all.Where(x => x.value >= tiers[i].MinDiv && x.value < upper).OrderByDescending(x => x.value).ToList();
            result.Add((tiers[i], inTier.Count, inTier.Take(6).Select(x => x.name).ToList()));
        }
        return result;
    }

    /// <summary>Unique bases (tiered by their most valuable uncorrupted unique) and exchange items the filter highlights.</summary>
    private static (List<(string name, double value)> Bases, List<(string name, double value)> Currency) Highlighted(IReadOnlyList<LootEntry> entries)
    {
        var sell = entries.Where(e => e.Verdict is LootVerdict.SellToPlayers or LootVerdict.Keep && e.Suspect is null).ToList();
        var uniqueBases = sell.Where(e => e.Item.Kind == LootKind.Unique && e.Item.BaseType is not null && !e.Item.Corrupted)
            .GroupBy(e => e.Item.BaseType!).Select(g => (name: g.Key, value: g.Max(e => e.Item.ValueDiv))).ToList();
        var currency = sell.Where(e => e.Item.Kind == LootKind.Currency)
            .GroupBy(e => e.Item.Name).Select(g => (name: g.Key, value: g.Max(e => e.Item.ValueDiv))).ToList();
        return (uniqueBases, currency);
    }

    /// <summary>Base-filter strictness (NeverSink's 0 soft … 6 uber-plus) for a character level: regular through the
    /// campaign, where most drops still matter; semi-strict once mapping; strict late, when only good drops matter.</summary>
    public static int AutoStrictness(int? characterLevel) => characterLevel switch
    {
        null or < 65 => 1,
        < 80 => 2,
        _ => 3,
    };

    /// <param name="characterLevel">Sets the tiers (<see cref="TiersFor"/>); the entries themselves are never level-filtered.</param>
    public static string Generate(IReadOnlyList<LootEntry> entries, PlayerProfile profile, string league, DateTime generatedUtc, string? baseFilter,
        string? priceBasis = null, int? characterLevel = null, (double? T1, double? T2, double? T3) tierOverrides = default, double perDiv = 1)
    {
        var tiers = TiersFor(characterLevel, tierOverrides, perDiv);
        var sb = new StringBuilder();
        sb.AppendLine(Loc.T($"# exile-ledger value layer — generated {generatedUtc:yyyy-MM-dd HH:mm} UTC for {league}",
            $"# exile-ledger: слой ценности — создан {generatedUtc:yyyy-MM-dd HH:mm} UTC для {league}"));
        if (priceBasis is not null) sb.AppendLine(Loc.T($"# Prices: {priceBasis}", $"# Цены: {priceBasis}"));
        sb.AppendLine(Loc.T($"# Highlights drops worth at least {profile.LootMinEx:0} Ex (sell to players, do not vendor); from {tiers[2].MinDiv:0.##} {Unit.Short} with a beam and a sound" +
                     $" (tiers for {(characterLevel is { } cl ? $"level {cl}" : "the campaign: no level set")}). Prices change: regenerate daily.",
            $"# Подсвечивает дроп дороже {profile.LootMinEx:0} Ex (продавайте игрокам, не торговцу); от {tiers[2].MinDiv:0.##} {Unit.Short} с лучом и звуком" +
                     $" (уровни для {(characterLevel is { } rl ? $"уровня {rl}" : "кампании: уровень не задан")}). Цены меняются: создавайте фильтр заново каждый день."));
        sb.AppendLine(Loc.T("# Advice only. This product isn't affiliated with or endorsed by Grinding Gear Games in any way.",
            "# Только советы. This product isn't affiliated with or endorsed by Grinding Gear Games in any way. (Этот продукт никак не связан с Grinding Gear Games и не одобрен ею.)"));
        sb.AppendLine();

        // Uniques are matched by base type (filters cannot see a unique's name): a base is tiered by its most
        // valuable unique, so a cheap unique on the same base also lights up. That is the usual trade-off. Corrupted
        // variants do not count: what drops is uncorrupted, and a corrupted price would light up the whole base.
        var (uniqueBases, currency) = Highlighted(entries);

        Blocks(sb, tiers, Loc.T("Uniques", "Уникальные"), "Rarity Unique", uniqueBases);
        Blocks(sb, tiers, Loc.T("Currency and other exchange items", "Валюта и другие предметы биржи"), null, currency);
        sb.AppendLine(Loc.T("# ---- end of exile-ledger layer ----", "# ---- конец слоя exile-ledger ----"));
        sb.AppendLine();
        if (!string.IsNullOrWhiteSpace(baseFilter)) sb.Append(baseFilter);
        return sb.ToString();
    }

    private static void Blocks(StringBuilder sb, Tier[] tiers, string title, string? condition, List<(string name, double value)> items)
    {
        for (var i = 0; i < tiers.Length; i++)
        {
            var t = tiers[i];
            var upper = i == 0 ? double.MaxValue : tiers[i - 1].MinDiv;
            var names = items.Where(x => x.value >= t.MinDiv && x.value < upper).Select(x => x.name).Distinct().OrderBy(n => n, StringComparer.Ordinal).ToList();
            if (names.Count == 0) continue;
            sb.AppendLine($"Show # exile-ledger {title} {t.Name} (≥ {(t.MinDiv > 0 ? t.MinDiv + " " + Unit.Short : Loc.T("your sell threshold", "ваш порог продажи"))})");
            if (condition is not null) sb.AppendLine($"    {condition}");
            sb.AppendLine($"    BaseType == {string.Join(' ', names.Select(Quote))}");
            sb.AppendLine($"    SetFontSize {t.FontSize}");
            sb.AppendLine($"    SetTextColor {t.Text}");
            sb.AppendLine($"    SetBorderColor {t.Border}");
            sb.AppendLine($"    SetBackgroundColor {t.Background}");
            if (t.Sound is { } sound) sb.AppendLine($"    PlayAlertSound {sound} 300");
            if (t.Effect is { } effect) sb.AppendLine($"    PlayEffect {effect}");
            if (t.Icon is { } icon) sb.AppendLine($"    MinimapIcon {icon}");
            sb.AppendLine();
        }
    }

    private static string Quote(string s) => "\"" + s.Replace("\"", "") + "\"";
}
