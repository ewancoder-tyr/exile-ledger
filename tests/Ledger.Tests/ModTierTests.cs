using System.Text;
using System.Text.Json;
using Ledger.Core;
using Ledger.Core.Analytics;
using Ledger.Ingest.GameData;
using ZstdSharp;

namespace Ledger.Tests;

/// <summary>Modifier tiers against the real ladders (tests/fixtures/gamedata/mod_tiers.json.zst, built 2026-12-08 from
/// repoe-fork's PoE2 export by <see cref="ModTierSync"/>).</summary>
public class ModTierTests
{
    private static readonly ModTierData Real = JsonSerializer.Deserialize<ModTierData>(
        new Decompressor().Unwrap(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "fixtures", "gamedata", "mod_tiers.json.zst"))).ToArray())!;

    private static ItemText Rare(string cls, string baseType, int ilvl, params string[] mods) =>
        ItemText.Parse($"Item Class: {cls}\nRarity: Rare\nGloom Thing\n{baseType}\n--------\nItem Level: {ilvl}\n--------\n" + string.Join("\n", mods) + "\n")!;

    private static ItemText WithRolls(ItemText t) => t with { Rolls = ModTiers.Read(Real, t) };

    [Fact]
    public void Ring_life_reads_its_tier_on_the_ring_ladder()
    {
        // Rings: +(100-119) life is the best of 8 tiers; 70-84 the third.
        var t = WithRolls(Rare("Rings", "Ruby Ring", 80, "+78 to maximum Life", "+25% to Fire Resistance (implicit)"));
        var life = Assert.Single(t.Rolls);
        Assert.Equal((3, 8), (life.Tier, life.Of));
        Assert.True(life.Good);
        Assert.False(life.Strong);
    }

    [Fact]
    public void The_same_life_roll_is_weak_on_a_body_armour()
    {
        var t = WithRolls(Rare("Body Armours", "Hexer's Robe", 80, "+78 to maximum Life"));
        var life = Assert.Single(t.Rolls);
        Assert.True(life.Of > 8);
        Assert.False(life.Good);
    }

    [Fact]
    public void Implicits_are_not_tiered_and_prefixed_bases_resolve()
    {
        var t = WithRolls(Rare("Body Armours", "Expert Hexer's Robe", 81, "+45% to Cold Resistance", "+29 to Intelligence"));
        Assert.Equal(2, t.Rolls.Count);
        Assert.Equal(1, t.Rolls.Single(r => r.Line.Contains("Cold")).Tier); // 41-45 is the top cold resistance tier
    }

    [Fact]
    public void Top_crit_chance_counts_as_strong_although_the_old_threshold_could_not_roll()
    {
        // Crit chance tops at 35-38%: the fixed "strong ≥ 45" never fired.
        var t = WithRolls(Rare("Helmets", "Cryptic Crown", 82, "36% increased Critical Hit Chance", "+190 to maximum Life"));
        var r = DropCheck.Read(t);
        Assert.Contains(r.Signals, s => s.Contains("critical hit chance") && s.Contains("T1/"));
        Assert.Contains(r.Tiers, s => s.StartsWith("T1/", StringComparison.Ordinal) && s.Contains("Critical"));
    }

    [Fact]
    public void Without_ladders_the_corrected_constants_apply()
    {
        var t = Rare("Helmets", "Cryptic Crown", 82, "36% increased Critical Hit Chance");
        Assert.Contains(DropCheck.Read(t).Signals, s => s.Contains("36% critical hit chance"));
        Assert.Empty(DropCheck.Read(t).Tiers);
    }

    [Fact]
    public void Shapes_ignore_numbers_and_ranges()
    {
        Assert.Equal("+# to maximum Life", ModTiers.Shape("+(42-49) to maximum Life"));
        Assert.Equal("+# to maximum Life", ModTiers.Shape("+112 to maximum Life"));
        Assert.Equal("Adds # to # Physical Damage", ModTiers.Shape("Adds (5-8) to (12-15) Physical Damage"));
        Assert.Equal("+(5-8) to Strength", ModTiers.StripMarkup("+(5-8) to [Strength|Strength]"));
    }

    [Fact]
    public void Build_groups_modifiers_into_ladders_per_base()
    {
        var mods = Encoding.UTF8.GetBytes("""
            { "Life1": { "text": "+(10-19) to maximum [Life|Life]", "required_level": 1 },
              "Life2": { "text": "+(20-29) to maximum [Life|Life]", "required_level": 10 },
              "Hyb1":  { "text": "(10-15)% increased Energy Shield\n+(5-8) to maximum Energy Shield", "required_level": 5 } }
            """);
        var byBase = Encoding.UTF8.GetBytes("""
            { "Rings": { "ring,default": { "bases": ["Metadata/Items/Rings/Ring1"],
                "mods": { "prefix": { "IncreasedLife": { "Life1": 1, "Life2": 10 }, "Hybrid": { "Hyb1": 5 } } } } },
              "Currency": { "currency,default": { "bases": ["Metadata/Items/Currency/X"], "mods": {} } } }
            """);
        var data = ModTierSync.Build(mods, byBase, new Dictionary<string, string> { ["Metadata/Items/Rings/Ring1"] = "Iron Ring" });
        var ladders = ModTiers.LaddersFor(data, "Iron Ring", "x")!;
        var life = ladders.Single(l => l.Shape == "+# to maximum Life");
        Assert.Equal([20.0, 10.0], life.Steps.Select(s => s.Min));
        Assert.Equal(2, ladders.Count(l => l.Hybrid));
    }
}

public class StashSearchTests
{
    private static readonly string[] Known =
    [
        "Exalted Orb", "Greater Exalted Orb", "Perfect Exalted Orb", "Chaos Orb", "Divine Orb", "Omen of Light", "Omen of Chance",
        "Orb of Annulment", "Omen of Dextral Annulment", "Regal Orb", "Uncut Skill Gem (Level 19)",
    ];

    [Fact]
    public void Each_target_gets_a_fragment_no_other_item_has()
    {
        var r = StashSearch.Build(["Omen of Light", "Divine Orb"], Known);
        var s = Assert.Single(r.Strings);
        Assert.StartsWith("\"", s);
        var tokens = s.Trim('"').Split('|');
        Assert.All(tokens, t => Assert.True(t.Length <= 4, t));
        foreach (var k in Known)
        {
            var hit = tokens.Any(t => k.ToLowerInvariant().Contains(t));
            Assert.Equal(k is "Omen of Light" or "Divine Orb", hit);
        }
        Assert.Empty(r.AlsoMatches);
    }

    [Fact]
    public void A_name_inside_a_longer_name_is_reported()
    {
        var r = StashSearch.Build(["Exalted Orb"], Known);
        Assert.Contains("greater exalted orb", r.AlsoMatches);
    }

    [Fact]
    public void Fragments_avoid_modifier_and_property_text()
    {
        var known = Known.Concat(StashSearch.CommonText).Append("+  to maximum Life").ToList();
        var r = StashSearch.Build(["Omen of Chance", "Regal Orb"], known);
        var tokens = r.Strings.SelectMany(s => s.Trim('"').Split('|')).ToList();
        foreach (var text in StashSearch.CommonText.Append("+ to maximum Life"))
            Assert.DoesNotContain(tokens, t => text.ToLowerInvariant().Contains(t));
    }

    [Fact]
    public void Long_lists_split_at_the_search_box_limit()
    {
        var names = Enumerable.Range(0, 80).Select(i => $"Item {(char)('a' + i % 26)}{(char)('a' + i / 26)}x{(char)('a' + (i * 7) % 26)} Thing").ToList();
        var r = StashSearch.Build(names, names);
        Assert.True(r.Strings.Count >= 1);
        Assert.All(r.Strings, s => Assert.True(s.Length <= StashSearch.MaxLength));
    }
}
