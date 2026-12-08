using System.Globalization;
using System.Text.RegularExpressions;

namespace Ledger.Core.Analytics;

/// <summary>What to do with a pasted non-unique drop.</summary>
/// <param name="Use">Not a trade either way: run it yourself (waystones, tablets below the top tiers).</param>
/// <param name="Signals">The modifiers or properties that carried the verdict, for display ("+112 life", "82% total resistances").</param>
/// <param name="Tiers">Every explicit modifier in a good tier or better, best first ("T1/13 +201 to maximum Life"), when the
/// base's tier ladders are known.</param>
public sealed record DropRead(Decision Decision, string Reason, bool Use, IReadOnlyList<string> Signals)
{
    public IReadOnlyList<string> Tiers { get; init; } = [];
}

/// <summary>
/// Reads a pasted non-unique item (rare, magic or normal gear, jewels, waystones, tablets) and says whether it is worth a
/// player trade or goes to the NPC. No documented source prices rares (the trade site is off limits), so this applies the
/// rules of thumb in <see cref="NonUniqueData.Rules"/> to the item's own modifiers: boots need movement speed; life and
/// resistances together sell; +skill levels, Spirit, high physical/spell damage and speed rolls sell; everything else is
/// vendored or disenchanted. "Sell" still means price it on the trade site first.
/// <para>When the item carries its tier reading (<see cref="ItemText.Rolls"/>, from the game data's modifier ladders) a
/// modifier counts by its tier on that base, as the overlay tools show it: strong = one of the two best tiers, good = the
/// top third. Otherwise the fixed numbers below apply; they were checked against the ladders on 2026-12-08
/// (docs/thirdparty-tools.md §1b: crit chance tops at 38%, a single rarity line at 19%, % energy shield at 110%).</para>
/// </summary>
public static partial class DropCheck
{
    /// <summary>A rolled number above which a modifier counts. Strong ≈ near the top tiers; good ≈ a solid roll.</summary>
    private sealed record Signal(Regex Pattern, double Good, double Strong, Func<double, string> Label, Func<string, bool>? Slot = null);

    private static bool IsBoots(string c) => c.Contains("Boots", StringComparison.OrdinalIgnoreCase);
    private static bool IsWeapon(string c) => WeaponClasses.Any(w => c.Contains(w, StringComparison.OrdinalIgnoreCase));
    private static readonly string[] WeaponClasses =
        ["Wand", "Staff", "Staves", "Bow", "Crossbow", "Quarterstaff", "Quarterstaves", "Spear", "Mace", "Sceptre", "Talisman", "Flail", "Sword", "Axe", "Claw", "Dagger"];

    private static readonly Signal[] Signals =
    [
        new(SkillLevels(), 2, 3, v => Loc.T($"+{v:0} to skill levels", $"+{v:0} к уровню умений")),
        new(MoveSpeed(), 25, 30, v => Loc.T($"{v:0}% movement speed", $"{v:0}% скорости передвижения"), IsBoots),
        new(Life(), 70, 100, v => Loc.T($"+{v:0} life", $"+{v:0} здоровья")),
        new(Spirit(), 30, 45, v => Loc.T($"+{v:0} Spirit", $"+{v:0} духа")),
        new(PhysPct(), 120, 170, v => Loc.T($"{v:0}% physical damage", $"{v:0}% физического урона"), IsWeapon),
        new(SpellPct(), 75, 105, v => Loc.T($"{v:0}% spell damage", $"{v:0}% урона от чар")),
        new(CastSpeed(), 20, 28, v => Loc.T($"{v:0}% cast speed", $"{v:0}% скорости сотворения чар")),
        new(AttackSpeed(), 12, 20, v => Loc.T($"{v:0}% attack speed", $"{v:0}% скорости атаки")),
        new(CritChance(), 25, 33, v => Loc.T($"{v:0}% critical hit chance", $"{v:0}% шанса крит. удара")),
        new(CritDamage(), 25, 35, v => Loc.T($"{v:0}% critical damage bonus", $"{v:0}% бонуса крит. урона")),
        new(Rarity(), 15, 18, v => Loc.T($"{v:0}% item rarity", $"{v:0}% редкости предметов")),
        new(FlatEs(), 50, 80, v => Loc.T($"+{v:0} energy shield", $"+{v:0} энергетического щита")),
        new(PctEs(), 80, 92, v => Loc.T($"{v:0}% energy shield", $"{v:0}% энергетического щита")),
    ];

    /// <summary>Total resistances that count as a selling point (single resistances + 3 × "all Elemental", chaos included).</summary>
    public const double GoodRes = 60, StrongRes = 90;
    /// <summary>Boots below this movement speed are vendored whatever else they roll.</summary>
    public const double BootsMinMove = 20;

    public static DropRead Read(ItemText item) => ReadCore(item) with { Tiers = GoodTiers(item) };

    private static DropRead ReadCore(ItemText item)
    {
        var cls = item.ItemClass ?? "";
        if (cls.Contains("Waystone", StringComparison.OrdinalIgnoreCase) || item.Name.StartsWith("Waystone", StringComparison.OrdinalIgnoreCase))
            return Waystone(item);
        if (cls.Contains("Tablet", StringComparison.OrdinalIgnoreCase) || (item.BaseType ?? item.Name).Contains("Tablet", StringComparison.OrdinalIgnoreCase))
            return Tablet(item);
        if (cls.Contains("Jewel", StringComparison.OrdinalIgnoreCase)) return Jewel(item);
        return Gear(item);
    }

    private static DropRead Gear(ItemText item)
    {
        var cls = item.ItemClass ?? "";
        var (baseDecision, baseWhy) = NonUnique.Verdict(item.Rarity, item.BaseType ?? item.Name, item.ItemLevel);
        var baseWanted = baseDecision is Decision.Sell or Decision.Check;
        if (item.Unidentified && item.Rarity == "Rare")
            return new(Decision.Check, Loc.T("Unidentified: identify it (Scroll of Wisdom) and paste it again, since rares are judged by their modifiers.",
                    "Не опознан: опознайте его (Scroll of Wisdom) и вставьте снова, ведь редкие предметы оцениваются по свойствам.")
                + (baseWanted ? " " + baseWhy : ""), false, []);

        var (score, strong, found) = Score(item, cls);
        var exceptional = Exceptional(item, cls);
        if (exceptional is not null) found.Add(exceptional);
        var list = string.Join(", ", found);

        // Boots live or die by movement speed.
        if (IsBoots(cls) && Max(item.Mods, MoveSpeed()) < BootsMinMove && exceptional is null && !baseWanted)
            return new(Decision.Vendor, Loc.T($"Boots without movement speed rarely sell{(found.Count > 0 ? $" ({list} is not enough)" : "")}. {Npc(item)}",
                $"Сапоги без скорости передвижения почти не продаются{(found.Count > 0 ? $" ({list} — мало)" : "")}. {Npc(item)}"), false, found);

        if (score >= 4 || strong >= 2)
            return new(Decision.Sell, Loc.T($"Worth a player trade: {list}. Search the trade site for items with these modifiers to price it, then list it in your Merchant tab.",
                $"Стоит продать игрокам: {list}. Найдите на сайте торговли предметы с такими свойствами, чтобы оценить, и выставьте во вкладку торговца."), false, found);
        if (score >= 2 || exceptional is not null)
            return new(Decision.Check, Loc.T($"Maybe worth a player trade: {list}. Search the trade site for these modifiers; if similar items are listed for under a few Exalted, vendor it.",
                $"Возможно, стоит продать игрокам: {list}. Поищите эти свойства на сайте торговли; если похожие выставлены дешевле нескольких Exalted, продайте торговцу."), false, found);
        if (baseWanted)
            return new(baseDecision, baseWhy + (found.Count > 0 ? Loc.T($" Modifiers: {list}.", $" Свойства: {list}.") : ""), false, found);
        var weak = found.Count > 0 ? Loc.T($"Only {list}: not enough for a player to pay for it. ", $"Только {list}: мало, чтобы игрок за это заплатил. ") : "";
        return new(Decision.Vendor, weak + Npc(item), false, found);
    }

    /// <summary>Strong = 2, good = 1; resistances counted as one total. A modifier with a known tier counts by its tier.</summary>
    private static (int Score, int Strong, List<string> Found) Score(ItemText item, string cls)
    {
        var mods = item.Mods;
        var score = 0;
        var strong = 0;
        var found = new List<string>();
        foreach (var s in Signals)
        {
            if (s.Slot is { } slot && !slot(cls)) continue;
            var (v, line) = MaxLine(mods, s.Pattern);
            if (line is null) continue;
            var roll = item.Rolls.FirstOrDefault(r => r.Line == line);
            bool isGood, isStrong;
            if (roll is not null) { isGood = roll.Good; isStrong = roll.Strong; }
            else { isGood = v >= s.Good; isStrong = v >= s.Strong; }
            if (!isGood) continue;
            score += isStrong ? 2 : 1;
            if (isStrong) strong++;
            found.Add(s.Label(v) + (roll is not null ? $" ({roll.Label})" : ""));
        }
        var res = Resistances(mods);
        if (res >= GoodRes)
        {
            var isStrong = res >= StrongRes;
            score += isStrong ? 2 : 1;
            if (isStrong) strong++;
            found.Add(Loc.T($"{res:0}% total resistances", $"{res:0}% сопротивлений в сумме"));
        }
        return (score, strong, found);
    }

    /// <summary>Explicit modifiers in a good tier or better, best tier first.</summary>
    public static IReadOnlyList<string> GoodTiers(ItemText item) =>
        item.Rolls.Where(r => r.Good).OrderBy(r => r.Tier).ThenByDescending(r => r.Of).Select(r => $"{r.Label} {r.Line}").ToList();

    /// <summary>Over-quality or over-socketed (NeverSink's "exceptional" rule), or null.</summary>
    private static string? Exceptional(ItemText item, string cls)
    {
        if (item.Corrupted) return null;
        if (item.Quality is >= 21) return Loc.T($"{item.Quality}% quality", $"качество {item.Quality}%");
        var big = new[] { "Body Armour", "Bow", "Crossbow", "Quarterstaff", "Staff", "Staves", "Talisman", "Two Hand" }.Any(x => cls.Contains(x, StringComparison.OrdinalIgnoreCase));
        return item.Sockets >= (big ? 3 : 2) && item.Sockets > 0
            ? Loc.T($"{item.Sockets} sockets", $"{item.Sockets} {Loc.Plural(item.Sockets, "гнездо", "гнезда", "гнёзд")}")
            : null;
    }

    private static DropRead Jewel(ItemText item)
    {
        if ((item.BaseType ?? item.Name).Contains("Time-Lost", StringComparison.OrdinalIgnoreCase))
            return new(Decision.Check, Loc.T("Time-Lost jewels (Trial of the Sekhemas) are price-checked by radius and modifiers: search the trade site before vendoring.",
                "Камни Time-Lost (Испытание Сехем) оцениваются по радиусу и свойствам: проверьте сайт торговли, прежде чем продавать торговцу."), false, []);
        if (item.Unidentified)
            return new(Decision.Check, Loc.T("Unidentified jewel: identify it and paste it again.", "Неопознанный самоцвет: опознайте и вставьте снова."), false, []);
        var good = item.Mods.Where(m => JewelGood().IsMatch(m)).ToList();
        if (item.Rarity == "Rare" && good.Count >= 3)
            return new(Decision.Check, Loc.T($"{good.Count} sought-after jewel modifiers (damage, crit, speed, energy shield): worth a trade-site search before vendoring.",
                $"{good.Count} востребованных свойства самоцвета (урон, крит, скорость, энергощит): стоит поискать на сайте торговли, прежде чем продавать торговцу."), false, good);
        return new(Decision.Vendor, Loc.T($"{(good.Count > 0 ? $"Only {good.Count} sought-after modifier{(good.Count == 1 ? "" : "s")}: most" : "Most")} jewels sell for little. {Npc(item)}",
            $"{(good.Count > 0 ? $"Востребованных свойств всего {good.Count}: большинство" : "Большинство")} самоцветов стоят мало. {Npc(item)}"), false, good);
    }

    private static DropRead Waystone(ItemText item)
    {
        var tier = item.WaystoneTier;
        var qty = item.PropertyInt("Item Quantity") ?? 0;
        var rar = item.PropertyInt("Item Rarity") ?? 0;
        var found = new List<string>();
        if (tier is { } t) found.Add(Loc.T($"tier {t}", $"уровень {t}"));
        if (qty > 0) found.Add(Loc.T($"+{qty}% quantity", $"+{qty}% количества"));
        if (rar > 0) found.Add(Loc.T($"+{rar}% rarity", $"+{rar}% редкости"));
        if (tier is >= 15 && (item.Rarity == "Rare" || item.Corrupted || qty >= 30))
            return new(Decision.Sell, Loc.T($"Top-tier waystones are what mappers buy ({string.Join(", ", found)}): run it if you map at this tier, otherwise sell it to players. Check the trade site for the going rate; never vendor it.",
                $"Мапперы покупают именно такие путевые камни ({string.Join(", ", found)}): пройдите, если играете на этом уровне, иначе продайте игрокам. Цену смотрите на сайте торговли; торговцу не продавайте."), false, found);
        if (tier is >= 15)
            return new(Decision.Check, Loc.T($"Tier {tier}: run it, or make it rare (with quantity/rarity) before selling; plain ones sell cheaply in bulk.",
                $"Уровень {tier}: пройдите его или сделайте редким (с количеством/редкостью) перед продажей; простые продаются дёшево оптом."), true, found);
        return new(Decision.Vendor, Loc.T($"{(tier is { } lt ? $"Tier {lt}" : "This tier")}: run it yourself, or combine three of the same tier and rarity into one tier higher at the reforging bench. Low-tier waystones are not worth a player trade; vendor the ones you have outgrown.",
            $"{(tier is { } rt ? $"Уровень {rt}" : "Этот уровень")}: пройдите сами или объедините три одного уровня и редкости в один уровнем выше на верстаке перековки. Путевые камни низких уровней не стоят сделки с игроком; ненужные продайте торговцу."), true, found);
    }

    private static DropRead Tablet(ItemText item)
    {
        var good = item.Mods.Where(m => m.Contains("Quantity", StringComparison.OrdinalIgnoreCase) || m.Contains("Rarity", StringComparison.OrdinalIgnoreCase)).ToList();
        if (item.Rarity is "Rare" or "Unique" || (item.Rarity == "Magic" && good.Count >= 2))
            return new(Decision.Check, Loc.T($"A {item.Rarity.ToLowerInvariant()} tablet{(good.Count > 0 ? $" with {good.Count} quantity/rarity modifier{(good.Count == 1 ? "" : "s")}" : "")}: these sell to players. Check the trade site, or use it if you run that mechanic.",
                $"Скрижаль ({item.Rarity}){(good.Count > 0 ? $" со свойствами количества/редкости: {good.Count}" : "")}: такие покупают игроки. Проверьте сайт торговли или используйте, если проходите эту механику."), false, good);
        return new(Decision.Vendor, Loc.T("Use it in a tower if you run that mechanic; plain tablets are not worth a player trade.",
            "Используйте в башне, если проходите эту механику; простые скрижали не стоят сделки с игроком."), true, good);
    }

    /// <summary>The NPC options for gear nobody will buy.</summary>
    private static string Npc(ItemText item)
    {
        var dis = item.Rarity switch
        {
            "Rare" => Loc.T(" or disenchant it for a Regal Shard (two with 6+ modifiers)", " или распылите на Regal Shard (два при 6+ свойствах)"),
            "Magic" => Loc.T(" or disenchant it for a Transmutation Shard", " или распылите на Transmutation Shard"),
            _ => "",
        };
        var salvage = item.Quality is > 0 || item.Sockets > 0
            ? Loc.T(" It has quality or sockets: salvaging gives quality currency or Artificer's Shards.", " У него есть качество или гнёзда: разбор даёт валюту качества или Artificer's Shards.")
            : "";
        return Loc.T($"Sell it to an NPC for gold{dis}.{salvage}", $"Продайте торговцу (NPC) за золото{dis}.{salvage}");
    }

    private static (double Value, string? Line) MaxLine(IReadOnlyList<string> mods, Regex pattern)
    {
        (double, string?) best = (0, null);
        foreach (var m in mods)
            if (pattern.Match(m) is { Success: true } x && double.Parse(x.Groups["v"].Value, CultureInfo.InvariantCulture) is var v && (best.Item2 is null || v > best.Item1))
                best = (v, m);
        return best;
    }

    private static double Max(IReadOnlyList<string> mods, Regex pattern) =>
        mods.Select(m => pattern.Match(m)).Where(m => m.Success).Select(m => double.Parse(m.Groups["v"].Value, CultureInfo.InvariantCulture)).DefaultIfEmpty(0).Max();

    /// <summary>Sum of all resistance rolls; "all Elemental Resistances" counts three times.</summary>
    public static double Resistances(IReadOnlyList<string> mods)
    {
        double total = 0;
        foreach (var m in mods)
        {
            if (AllRes().Match(m) is { Success: true } a) total += 3 * double.Parse(a.Groups["v"].Value, CultureInfo.InvariantCulture);
            else
                foreach (Match r in OneRes().Matches(m))
                    total += double.Parse(r.Groups["v"].Value, CultureInfo.InvariantCulture) * (r.Groups["n"].Value.Contains(" and ", StringComparison.Ordinal) ? 2 : 1);
        }
        return total;
    }

    [GeneratedRegex(@"^\+(?<v>\d+) to Level of all .*Skills", RegexOptions.IgnoreCase)]
    private static partial Regex SkillLevels();
    [GeneratedRegex(@"^(?<v>\d+)% increased Movement Speed", RegexOptions.IgnoreCase)]
    private static partial Regex MoveSpeed();
    [GeneratedRegex(@"^\+(?<v>\d+) to maximum Life", RegexOptions.IgnoreCase)]
    private static partial Regex Life();
    [GeneratedRegex(@"^\+(?<v>\d+) to Spirit", RegexOptions.IgnoreCase)]
    private static partial Regex Spirit();
    [GeneratedRegex(@"^(?<v>\d+)% increased Physical Damage$", RegexOptions.IgnoreCase)]
    private static partial Regex PhysPct();
    [GeneratedRegex(@"^(?<v>\d+)% increased Spell Damage", RegexOptions.IgnoreCase)]
    private static partial Regex SpellPct();
    [GeneratedRegex(@"^(?<v>\d+)% increased Cast Speed", RegexOptions.IgnoreCase)]
    private static partial Regex CastSpeed();
    [GeneratedRegex(@"^(?<v>\d+)% increased Attack Speed", RegexOptions.IgnoreCase)]
    private static partial Regex AttackSpeed();
    [GeneratedRegex(@"^(?<v>\d+)% increased Critical Hit Chance", RegexOptions.IgnoreCase)]
    private static partial Regex CritChance();
    [GeneratedRegex(@"^\+?(?<v>\d+)% (increased|to) Critical Damage Bonus", RegexOptions.IgnoreCase)]
    private static partial Regex CritDamage();
    [GeneratedRegex(@"^(?<v>\d+)% increased Rarity of Items found", RegexOptions.IgnoreCase)]
    private static partial Regex Rarity();
    [GeneratedRegex(@"^\+(?<v>\d+) to maximum Energy Shield", RegexOptions.IgnoreCase)]
    private static partial Regex FlatEs();
    [GeneratedRegex(@"^(?<v>\d+)% increased Energy Shield$", RegexOptions.IgnoreCase)]
    private static partial Regex PctEs();
    [GeneratedRegex(@"^\+(?<v>\d+)% to all Elemental Resistances", RegexOptions.IgnoreCase)]
    private static partial Regex AllRes();
    [GeneratedRegex(@"^\+(?<v>\d+)% to (?<n>(Fire|Cold|Lightning|Chaos)( and (Fire|Cold|Lightning|Chaos))?) Resistances?", RegexOptions.IgnoreCase)]
    private static partial Regex OneRes();
    [GeneratedRegex(@"(Critical|Attack Speed|Cast Speed|Skill Speed|increased Damage|Spell Damage|Attack Damage|Minion|Energy Shield|Elemental Damage|Physical Damage)", RegexOptions.IgnoreCase)]
    private static partial Regex JewelGood();
}
