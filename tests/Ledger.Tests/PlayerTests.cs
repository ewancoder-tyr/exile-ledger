using Ledger.Core;
using Ledger.Core.Analytics;

namespace Ledger.Tests;

public class SuspectDataTests
{
    private static PhaseValue V(int phase, double div, int hours = 100) => new(phase, div, div * 100, 10, hours);

    [Fact]
    public void Phase_on_few_traded_hours_is_suspect()
    {
        var r = Lifecycle.FlagSuspects([V(4, 0.03), V(5, 0.06), V(6, 8.0, hours: 6)]);
        Assert.Null(r[0].Suspect);
        Assert.Contains("6 traded hours", r[2].Suspect);
    }

    [Fact]
    public void Isolated_spike_between_two_phases_is_suspect_but_a_steady_rise_is_not()
    {
        var spike = Lifecycle.FlagSuspects([V(2, 0.01), V(3, 0.2), V(4, 0.012)]);
        Assert.StartsWith("spike", spike[1].Suspect);
        var rise = Lifecycle.FlagSuspects([V(2, 0.01), V(3, 0.03), V(4, 0.09)]);
        Assert.All(rise, v => Assert.Null(v.Suspect));
    }

    [Fact]
    public void Launch_premium_in_the_first_phase_is_not_flagged()
    {
        // Week-1 premium: day 0–3 at 10x the day 3–7 price is a real effect.
        var r = Lifecycle.FlagSuspects([V(0, 1.0), V(1, 0.1), V(2, 0.09)]);
        Assert.Null(r[0].Suspect);
    }

    [Fact]
    public void Moves_leave_out_suspect_leagues_and_count_them()
    {
        var clean = Lifecycle.FlagSuspects([V(5, 0.05), V(6, 0.06)]);
        var tail = Lifecycle.FlagSuspects([V(5, 0.06), V(6, 8.0, hours: 6)]);
        var m = Lifecycle.Moves([clean, tail]).Single(x => x.FromPhase == 5 && x.ToPhase == 6);
        Assert.Equal(1, m.N);
        Assert.Equal(1, m.Excluded);
        Assert.Equal(0.2, m.MedianDiv, 6);
    }
}

public class HorizonTests
{
    [Fact]
    public void Horizon_is_the_earliest_of_milestone_stop_and_league_end()
    {
        var p = PlayerProfile.Default; // milestones 10, 21; stop 56
        Assert.Equal(10, Horizons.Next(p, 2, null)!.Day);
        Assert.Equal(21, Horizons.Next(p, 12, null)!.Day);
        Assert.Equal(15, Horizons.Next(p, 12, 15)!.Day);
        Assert.Null(Horizons.Next(p, 60, null));
    }

    [Fact]
    public void Target_phase_is_the_phase_of_the_horizon_and_none_inside_the_current_phase()
    {
        Assert.Equal(2, Horizons.TargetPhase(1, new Horizon(10, "x")));   // day 0–3 → day 7–14
        Assert.Equal(3, Horizons.TargetPhase(1, new Horizon(21, "x")));   // → day 14–30
        Assert.Equal(1, Horizons.TargetPhase(1, new Horizon(7, "x")));    // boundary belongs to the phase ending there
        Assert.Null(Horizons.TargetPhase(90, new Horizon(97, "end")));    // inside day 60–120
        Assert.Equal(6, Horizons.TargetPhase(90, null));                 // no horizon: next phase
    }
}

public class HoldingsParserTests
{
    private static readonly List<(int, string)> Items =
    [
        (1, "Divine Orb"), (2, "Exalted Orb"), (3, "Greater Exalted Orb"), (4, "Chaos Orb"), (5, "Omen of Light"),
        (6, "Orb of Alchemy"), (7, "Mirror of Kalandra"),
    ];

    [Theory]
    [InlineData("divine 12, exalted 340, omen of light 1")]
    [InlineData("divine 12 exalted 340 \"omen of light\" 1")]
    [InlineData("Divine Orb: 12\nExalted Orb: 340\nOmen of Light: 1")]
    [InlineData("12 divine\n340x Exalted Orb\n1 omen of light")]
    public void Common_formats_parse(string text)
    {
        var r = HoldingsParser.Parse(text, Items);
        Assert.Empty(r.Unknown);
        Assert.Equal(12, r.Items.Single(i => i.ItemId == 1).Qty);
        Assert.Equal(340, r.Items.Single(i => i.ItemId == 2).Qty);
        Assert.Equal(1, r.Items.Single(i => i.ItemId == 5).Qty);
    }

    [Fact]
    public void Short_names_suffixes_and_unknowns()
    {
        var r = HoldingsParser.Parse("ex 1.5k, alch 30, mirror 1, banana 3", Items);
        Assert.Equal(1500, r.Items.Single(i => i.ItemId == 2).Qty);
        Assert.Equal(30, r.Items.Single(i => i.ItemId == 6).Qty);
        Assert.Equal(1, r.Items.Single(i => i.ItemId == 7).Qty);
        Assert.Equal(["banana 3"], r.Unknown);
    }

    [Fact]
    public void Pasted_in_game_item_uses_its_stack_size()
    {
        var text = "Item Class: Stackable Currency\nRarity: Currency\nChaos Orb\n--------\nStack Size: 17/40\n--------\nRerolls modifiers";
        var r = HoldingsParser.Parse(text, Items);
        Assert.Equal(17, r.Items.Single().Qty);
        Assert.Equal(4, r.Items.Single().ItemId);
    }

    [Fact]
    public void Item_text_reads_uniques()
    {
        var t = ItemText.Parse("Item Class: Belts\nRarity: Unique\nMageblood\nUtility Belt\n--------\nRequires: Level 55\n--------\nItem Level: 81\n--------\nCorrupted")!;
        Assert.Equal(("Unique", "Mageblood", "Utility Belt", 81, true), (t.Rarity, t.Name, t.BaseType, t.ItemLevel, t.Corrupted));
    }
}

public class TodayTests
{
    private static AdvicePick Pick(int id, AdviceSide side, double score) =>
        new(id, $"item {id}", side, score, "why", Math.Exp(score) - 1, "day 0–3 → day 7–14", []);

    private static readonly PlayerProfile P = PlayerProfile.Default;

    [Fact]
    public void Sells_what_is_held_and_falls_and_lists_the_rest_as_watch()
    {
        var market = new Dictionary<int, MarketQuote> { [10] = new(10, "item 10", 0.5, 1000), [11] = new(11, "item 11", 1, 1000) };
        var plan = Today.Plan(P, [], [Pick(10, AdviceSide.Sell, -0.5), Pick(11, AdviceSide.Sell, -0.5)], [], market,
            [new Holding(10, 40), new Holding(1, 3)], divineId: 1, exaltedId: 2, exPerDiv: 100);
        var a = Assert.Single(plan.Actions);
        Assert.Equal((ActionKind.Sell, 10, 40.0), (a.Kind, a.ItemId, a.Qty));
        Assert.True(a.ExpectedGainDiv > 0);
        Assert.Contains(plan.Watch, w => w.ItemId == 11);
        Assert.Equal(23, plan.WealthDiv, 6);
    }

    [Fact]
    public void Converts_only_exalts_above_the_reserve()
    {
        var market = new Dictionary<int, MarketQuote> { [2] = new(2, "Exalted Orb", 0.01, 10000) };
        var plan = Today.Plan(P, [], [], [Pick(2, AdviceSide.Sell, -0.6)], market,
            [new Holding(2, 350)], divineId: 1, exaltedId: 2, exPerDiv: 100);
        var a = Assert.Single(plan.Actions);
        Assert.Equal((ActionKind.Convert, 300.0), (a.Kind, a.Qty));
    }

    [Fact]
    public void No_buys_below_minimum_wealth_and_size_is_capped_by_liquidity()
    {
        var market = new Dictionary<int, MarketQuote> { [20] = new(20, "item 20", 1, 30) };
        var poor = Today.Plan(P, [Pick(20, AdviceSide.Buy, 0.8)], [], [], market, [new Holding(1, 5)], 1, 2, 100);
        Assert.Empty(poor.Actions);
        Assert.Contains(poor.Watch, w => w.ItemId == 20);

        var rich = Today.Plan(P, [Pick(20, AdviceSide.Buy, 0.8)], [], [], market, [new Holding(1, 200)], 1, 2, 100);
        var a = Assert.Single(rich.Actions);
        Assert.Equal(3, a.Qty); // 10% of 30 Div/day at 1 Div each, though 20% of wealth would allow 40
    }

    [Fact]
    public void Burn_and_preserve_objectives()
    {
        var market = new Dictionary<int, MarketQuote> { [20] = new(20, "item 20", 1, 1000) };
        var burn = Today.Plan(P with { Objective = Objective.Burn }, [Pick(20, AdviceSide.Buy, 0.8)], [], [], market, [new Holding(1, 200)], 1, 2, 100);
        Assert.Empty(burn.Actions);
        var preserve = Today.Plan(P with { Objective = Objective.Preserve }, [Pick(20, AdviceSide.Buy, 0.8)], [], [], market, [new Holding(1, 200)], 1, 2, 100);
        Assert.DoesNotContain(preserve.Actions, a => a.Kind == ActionKind.Buy);
    }

    private static readonly HoldTarget Hold = new(30, "Store item", 0.5, 0.2, 4, "day 21", "beat Divines in 4/4");

    [Fact]
    public void Where_to_hold_becomes_a_capped_convert_action_and_counts_what_is_held()
    {
        var market = new Dictionary<int, MarketQuote> { [30] = new(30, "Store item", 2, 10000) };
        var plan = Today.Plan(P, [], [], [], market, [new Holding(1, 100)], 1, 2, 100, Hold);
        var a = Assert.Single(plan.Actions);
        Assert.Equal((ActionKind.Convert, 30, 10.0), (a.Kind, a.ItemId, a.Qty)); // a fifth of 100 Div at 2 Div each
        Assert.Equal(10, a.ExpectedGainDiv, 6);
        Assert.Contains("where to hold", a.Instruction);

        // Already holding 15 Div of it: only the rest of the fifth.
        var topUp = Today.Plan(P, [], [], [], market, [new Holding(1, 85), new Holding(30, 7.5)], 1, 2, 100, Hold);
        Assert.Equal(2, Assert.Single(topUp.Actions).Qty);

        // Preserve gets it (it is about keeping value); a poor player only sees it as a watch item.
        Assert.Single(Today.Plan(P with { Objective = Objective.Preserve }, [], [], [], market, [new Holding(1, 100)], 1, 2, 100, Hold).Actions);
        var poor = Today.Plan(P, [Pick(30, AdviceSide.Buy, 0.1)], [], [], market, [new Holding(1, 5)], 1, 2, 100, Hold);
        Assert.Empty(poor.Actions);
        Assert.Single(poor.Watch, w => w.ItemId == 30); // once, though both the buy list and where-to-hold name it
    }

    [Fact]
    public void Where_to_hold_replaces_a_weaker_buy_of_the_same_item()
    {
        var market = new Dictionary<int, MarketQuote> { [30] = new(30, "Store item", 2, 10000) };
        var plan = Today.Plan(P, [Pick(30, AdviceSide.Buy, 0.1)], [], [], market, [new Holding(1, 100)], 1, 2, 100, Hold);
        Assert.Equal(ActionKind.Convert, Assert.Single(plan.Actions).Kind);
    }
}

public class LootTests
{
    private static LootCandidate U(string name, string baseType, double div, int listings, int req, int? drop = 1) =>
        new(LootKind.Unique, null, name, baseType, "Belt", div, listings, drop, req, null, null, null, null);

    [Fact]
    public void Valuable_uniques_are_sold_to_players_cheap_ones_vendored_thin_ones_flagged()
    {
        var r = Loot.Classify([U("Mageblood", "Utility Belt", 145, 5000, 55), U("Junk", "Leather Belt", 0.001, 300, 10),
            U("Odd", "Wide Belt", 7000, 2, 60)], PlayerProfile.Default, new Rates(400, null));
        Assert.Equal(LootVerdict.SellToPlayers, r.Single(e => e.Item.Name == "Mageblood").Verdict);
        Assert.Equal(LootVerdict.Vendor, r.Single(e => e.Item.Name == "Junk").Verdict);
        var odd = r.Single(e => e.Item.Name == "Odd");
        Assert.Equal(LootVerdict.Vendor, odd.Verdict);
        Assert.Contains("listings", odd.Suspect);
    }

    [Fact]
    public void Filter_strictness_follows_character_level()
    {
        Assert.Equal(1, LootFilter.AutoStrictness(null));
        Assert.Equal(1, LootFilter.AutoStrictness(30));
        Assert.Equal(2, LootFilter.AutoStrictness(70));
        Assert.Equal(3, LootFilter.AutoStrictness(85));
    }

    [Fact]
    public void Very_high_price_needs_more_listings()
    {
        Assert.NotNull(Loot.UniqueSuspect(10, 6989));
        Assert.Null(Loot.UniqueSuspect(5000, 145));
        Assert.Null(Loot.UniqueSuspect(10, 50));
    }

    private static LootCandidate C(int id, string name, string group, int? drop, double div = 1) =>
        new(LootKind.Currency, id, name, null, group, div, null, drop, null, null, null, null, null);

    [Fact]
    public void Items_and_currency_are_filtered_to_what_can_drop_at_the_character_level()
    {
        var p = PlayerProfile.Default with { CharacterLevel = 20 };
        var r = Loot.Classify([U("Low", "Ring", 5, 100, 28), U("High", "Ring", 5, 100, 40),
            C(1, "Hinekora's Lock", "Currency", 70), C(2, "Regal Orb", "Currency", 5), C(3, "Omen of Light", "Omens", 1),
            C(4, "Orb of Transmutation", "Currency", 1), C(5, "Fracturing Orb", "Currency", 1)], p, new Rates(400, null));
        Assert.Contains(r, e => e.Item.Name == "Low");
        Assert.DoesNotContain(r, e => e.Item.Name == "High");
        Assert.Equal(["Orb of Transmutation", "Regal Orb"], r.Where(e => e.Item.Kind == LootKind.Currency).Select(e => e.Item.Name).Order());
        // Without a level (price check, filter) nothing is left out.
        Assert.Equal(7, Loot.Classify(r.Select(e => e.Item).Concat([C(1, "Hinekora's Lock", "Currency", 70), C(3, "Omen of Light", "Omens", 1),
            C(5, "Fracturing Orb", "Currency", 1), U("High", "Ring", 5, 100, 40)]), PlayerProfile.Default, new Rates(400, null)).Count);
    }

    [Theory]
    [InlineData("Omens", "Omen of Light", 1, false, "endgame: Omens")]
    [InlineData("Fragments", "Breachlord Sac", 1, false, "endgame: Fragments")]
    [InlineData("Currency", "Fracturing Orb", 1, false, null)]
    [InlineData("Splinters", "Breach Splinter", 1, false, null)]
    [InlineData("Currency", "Orb of Augmentation", 1, true, "anywhere")]
    [InlineData("Uncut Gems", "Uncut Skill Gem (Level 1)", 1, true, "anywhere")]
    [InlineData("Currency", "Perfect Jeweller's Orb", 65, true, "area level 65+")]
    [InlineData("Runes", "Lesser Iron Rune", 5, true, "area level 5+")]
    public void Drop_sources(string category, string name, int drop, bool campaign, string? label)
    {
        var s = DropSources.Of(category, name, drop);
        Assert.Equal(campaign, s.Campaign);
        if (label is not null) Assert.Equal(label, s.Label);
    }

    [Fact]
    public void Currency_that_usually_rises_is_kept_and_cheap_currency_is_never_vendored()
    {
        var rise = new LootCandidate(LootKind.Currency, 1, "Omen", null, "Omens", 0.5, null, 1, null, null, 0.8, "day 21", null);
        var cheap = new LootCandidate(LootKind.Currency, 2, "Transmute", null, "Currency", 0.0001, null, 1, null, null, null, null, null);
        var r = Loot.Classify([rise, cheap], PlayerProfile.Default, new Rates(400, null));
        Assert.Equal(LootVerdict.Keep, r.Single(e => e.Item.ItemId == 1).Verdict);
        Assert.Equal(LootVerdict.LowValue, r.Single(e => e.Item.ItemId == 2).Verdict);
    }

    [Fact]
    public void Filter_tiers_unique_bases_by_their_best_unique_and_keeps_the_base_filter_after()
    {
        var entries = Loot.Classify([U("Mageblood", "Utility Belt", 145, 5000, 55), U("Mid", "Heavy Belt", 1, 100, 30),
            U("Small", "Chain Belt", 0.05, 100, 10), U("Junk", "Leather Belt", 0.001, 300, 10)], PlayerProfile.Default, new Rates(400, null));
        var text = LootFilter.Generate(entries, PlayerProfile.Default, "Test", new DateTime(2026, 12, 11), "Show\n    Class \"Belts\"\n");
        var t1 = text.IndexOf("T1", StringComparison.Ordinal);
        var t2 = text.IndexOf("T2", StringComparison.Ordinal);
        Assert.True(t1 >= 0 && t2 > t1);
        Assert.Contains("BaseType == \"Utility Belt\"", text[t1..t2]);
        Assert.Contains("BaseType == \"Heavy Belt\"", text[t2..]);
        Assert.DoesNotContain("Leather Belt", text);
        Assert.DoesNotContain("Hide", text);
        Assert.EndsWith("Show\n    Class \"Belts\"\n", text);
        // The lowest tier is quiet: a label colour, no sound, beam or minimap icon.
        var t4 = text[text.IndexOf("T4", StringComparison.Ordinal)..text.IndexOf("end of exile-ledger", StringComparison.Ordinal)];
        Assert.DoesNotContain("PlayAlertSound", t4);
        Assert.DoesNotContain("PlayEffect", t4);
        Assert.DoesNotContain("MinimapIcon", t4);
    }

    [Fact]
    public void Campaign_tiers_beam_cheaper_drops_than_mapping_tiers()
    {
        // 0.3 Div: a sound and beam in the campaign, only a quiet label at level 85.
        var entries = Loot.Classify([U("Find", "Chain Belt", 0.3, 100, 10)], PlayerProfile.Default, new Rates(400, null));
        string BlockOf(int? level)
        {
            var text = LootFilter.Generate(entries, PlayerProfile.Default, "Test", new DateTime(2026, 12, 11), null, null, level);
            var at = text.IndexOf("Show # exile-ledger", StringComparison.Ordinal);
            return text[at..text.IndexOf("\n\n", at, StringComparison.Ordinal)];
        }
        Assert.Contains("PlayAlertSound", BlockOf(20));
        Assert.Contains("PlayAlertSound", BlockOf(null));
        Assert.DoesNotContain("PlayAlertSound", BlockOf(85));
        Assert.Equal([2.0, 0.5, 0.1, 0], LootFilter.TiersFor(20).Select(t => t.MinDiv));
    }

    [Fact]
    public void Corrupted_variants_do_not_tier_a_unique_base()
    {
        var corrupted = U("Voices (corrupted)", "Sapphire", 1389, 76, 0) with { Corrupted = true };
        var entries = Loot.Classify([corrupted, U("Plain", "Sapphire", 0.1, 100, 0)], PlayerProfile.Default, new Rates(400, null));
        var text = LootFilter.Generate(entries, PlayerProfile.Default, "Test", new DateTime(2026, 12, 11), null, "past leagues");
        Assert.Contains("# Prices: past leagues", text);
        Assert.DoesNotContain("T1", text);
        Assert.Contains("BaseType == \"Sapphire\"", text); // still there, at the plain unique's tier
    }
}

public class ItemGroupTests
{
    [Theory]
    [InlineData("Omen", new string[0], "Omens")]
    [InlineData("SoulCore", new[] { "rune", "rune_normal" }, "Runes")]
    [InlineData("SoulCore", new[] { "soul_core", "soul_core_tier3" }, "Soul Cores")]
    [InlineData("StackableCurrency", new[] { "essence", "currency" }, "Essences")]
    [InlineData("StackableCurrency", new[] { "currency", "default" }, "Currency")]
    [InlineData("Support Skill Gem", new[] { "support_gem", "gem" }, "Lineage Gems")]
    public void Groups(string itemClass, string[] tags, string expected) => Assert.Equal(expected, ItemGroups.Of(itemClass, tags));
}
