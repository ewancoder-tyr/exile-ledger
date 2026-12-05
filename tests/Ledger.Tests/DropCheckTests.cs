using Ledger.Core;
using Ledger.Core.Analytics;

namespace Ledger.Tests;

/// <summary>Pasted non-unique drops: the parser's properties and modifiers, and the player-trade-or-NPC verdict.</summary>
public class DropCheckTests
{
    private const string GoodRobe = """
        Item Class: Body Armours
        Rarity: Rare
        Doom Shell
        Expert Hexer's Robe
        --------
        Energy Shield: 412 (augmented)
        --------
        Requires: Level 75, 154 Int
        --------
        Item Level: 81
        --------
        +112 to maximum Energy Shield
        85% increased Energy Shield
        +45% to Cold Resistance
        +38% to Lightning Resistance
        +29 to Intelligence
        +78 to maximum Life
        """;

    [Fact]
    public void Parser_reads_modifiers_without_properties_or_requirements()
    {
        var t = ItemText.Parse(GoodRobe)!;
        Assert.Equal(81, t.ItemLevel);
        Assert.Contains("+78 to maximum Life", t.Mods);
        Assert.Contains("85% increased Energy Shield", t.Mods);
        Assert.DoesNotContain(t.Mods, m => m.Contains("Requires") || m.Contains("Energy Shield: "));
        Assert.Equal(6, t.Mods.Count);
    }

    [Fact]
    public void Parser_strips_tags_and_advanced_roll_ranges()
    {
        var t = ItemText.Parse("Item Class: Rings\nRarity: Rare\nX\nRuby Ring\n--------\nItem Level: 80\n--------\n" +
                               "+25(20-30)% to Fire Resistance (implicit)\n--------\n{ Prefix Modifier \"Hale\" (Tier: 7) — Life }\n+78(70-89) to maximum Life\n")!;
        Assert.Equal(["+25% to Fire Resistance", "+78 to maximum Life"], t.Mods);
    }

    [Fact]
    public void Uncut_gem_level_picks_the_exchange_item()
    {
        var t = ItemText.Parse("Item Class: Uncut Skill Gems\nRarity: Currency\nUncut Skill Gem\n--------\nLevel: 19\n--------\n")!;
        Assert.Equal(19, t.GemLevel);
        Assert.Equal("Uncut Skill Gem (Level 19)", t.LookupName);
        Assert.Equal(("Uncut Skill Gem (Level 19)", 1.0), HoldingsParser.PastedItem("Item Class: Uncut Skill Gems\nRarity: Currency\nUncut Skill Gem\n--------\nLevel: 19\n"));
    }

    [Fact]
    public void Life_and_resistances_with_energy_shield_sell_to_players()
    {
        var r = DropCheck.Read(ItemText.Parse(GoodRobe)!);
        Assert.Equal(Decision.Sell, r.Decision);
        Assert.Contains(r.Signals, s => s.Contains("life"));
        Assert.Contains(r.Signals, s => s.Contains("83% total resistances"));
    }

    [Fact]
    public void Rare_with_nothing_players_want_goes_to_the_npc()
    {
        var r = DropCheck.Read(ItemText.Parse("Item Class: Gloves\nRarity: Rare\nX\nRiveted Mitts\n--------\nItem Level: 40\n--------\n" +
                                              "+12 to Strength\n+15% to Fire Resistance\n+20 to maximum Life\n")!);
        Assert.Equal(Decision.Vendor, r.Decision);
        Assert.Contains("Regal Shard", r.Reason);
    }

    [Fact]
    public void Boots_without_movement_speed_are_vendored_even_with_life()
    {
        var r = DropCheck.Read(ItemText.Parse("Item Class: Boots\nRarity: Rare\nX\nLeatherbound Boots\n--------\nItem Level: 70\n--------\n" +
                                              "+90 to maximum Life\n+40% to Cold Resistance\n")!);
        Assert.Equal(Decision.Vendor, r.Decision);
        Assert.Contains("movement speed", r.Reason);
    }

    [Fact]
    public void Boots_with_top_movement_speed_and_life_sell()
    {
        var r = DropCheck.Read(ItemText.Parse("Item Class: Boots\nRarity: Rare\nX\nLeatherbound Boots\n--------\nItem Level: 82\n--------\n" +
                                              "35% increased Movement Speed\n+110 to maximum Life\n+40% to Cold Resistance\n+38% to Fire Resistance\n")!);
        Assert.Equal(Decision.Sell, r.Decision);
    }

    [Fact]
    public void Skill_levels_alone_are_worth_a_check()
    {
        var r = DropCheck.Read(ItemText.Parse("Item Class: Wands\nRarity: Rare\nX\nAttuned Wand\n--------\nItem Level: 79\n--------\n" +
                                              "+3 to Level of all Spell Skills\n+20 to Intelligence\n")!);
        Assert.Equal(Decision.Check, r.Decision);
    }

    [Fact]
    public void Unidentified_rare_asks_to_identify()
    {
        var r = DropCheck.Read(ItemText.Parse("Item Class: Helmets\nRarity: Rare\nHelmet\n--------\nItem Level: 80\n--------\nUnidentified\n")!);
        Assert.Equal(Decision.Check, r.Decision);
        Assert.Contains("identify", r.Reason, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void Top_tier_rare_waystone_sells_low_tier_is_run()
    {
        var top = ItemText.Parse("Item Class: Waystones\nRarity: Rare\nWaystone (Tier 15)\n--------\nWaystone Tier: 15\nItem Quantity: +38%\nItem Rarity: +45%\n--------\nItem Level: 79\n")!;
        Assert.Equal(15, top.WaystoneTier);
        Assert.Equal(38, top.PropertyInt("Item Quantity"));
        var r = DropCheck.Read(top);
        Assert.Equal(Decision.Sell, r.Decision);
        Assert.False(r.Use);

        var low = DropCheck.Read(ItemText.Parse("Item Class: Waystones\nRarity: Normal\nWaystone (Tier 6)\n--------\nWaystone Tier: 6\n")!);
        Assert.True(low.Use);
        Assert.Equal(Decision.Vendor, low.Decision);
    }

    [Fact]
    public void Jewels_need_several_wanted_modifiers()
    {
        var two = DropCheck.Read(ItemText.Parse("Item Class: Jewels\nRarity: Rare\nX\nSapphire\n--------\nItem Level: 80\n--------\n" +
                                                "14% increased Critical Damage Bonus\n12% increased Attack Speed\n")!);
        Assert.Equal(Decision.Vendor, two.Decision);
        var four = DropCheck.Read(ItemText.Parse("Item Class: Jewels\nRarity: Rare\nX\nSapphire\n--------\nItem Level: 80\n--------\n" +
                                                 "14% increased Critical Damage Bonus\n12% increased Attack Speed\n10% increased Spell Damage\n8% increased maximum Energy Shield\n")!);
        Assert.Equal(Decision.Check, four.Decision);
    }

    [Fact]
    public void Resistances_count_all_elemental_three_times_and_dual_twice()
    {
        Assert.Equal(30 + 2 * 20 + 3 * 10, DropCheck.Resistances(["+30% to Fire Resistance", "+20% to Cold and Lightning Resistances", "+10% to all Elemental Resistances"]));
    }

    [Fact]
    public void Wanted_base_keeps_its_reference_verdict_without_modifier_signals()
    {
        var r = DropCheck.Read(ItemText.Parse("Item Class: Rings\nRarity: Normal\nPrismatic Ring\n--------\nItem Level: 82\n")!);
        Assert.Equal(Decision.Sell, r.Decision);
        Assert.Contains("Prismatic Ring", r.Reason);
    }
}
