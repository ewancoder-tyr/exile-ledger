using Ledger.App.Telegram;
using Ledger.Core;
using Ledger.Core.Analytics;

namespace Ledger.Tests;

/// <summary>Server-written sentences come out in Russian under <c>Loc.Use("ru")</c> and stay byte-identical in English.</summary>
public class LocTests
{
    private static readonly DecideInput Input = new(1, 3, -0.2, 0.1, 100, "c:1", null);

    private static AssetDecision CrashingUnique() =>
        Decide.One(new Asset("u:mb", AssetKind.Unique, null, "Mageblood", "g", 500, true, false, null, false,
            new Dictionary<int, AssetPrior> { [3] = new(-0.75, -0.8, -0.5, 5, 1) }), Input);

    [Fact]
    public void Decide_reason_and_label_follow_the_language()
    {
        using (Loc.Use("en"))
        {
            var d = CrashingUnique();
            Assert.Equal("Sell now at ≈ 500 Div: usually -75% in Divines by day 14–30 (5 leagues, best -50%).", d.Reason);
            Assert.Equal("Sell now", Decide.Label(d.Decision));
        }
        using (Loc.Use("ru"))
        {
            var d = CrashingUnique();
            Assert.Equal("Продайте сейчас по ≈ 500 Div: обычно -75% в Divine к фазе «день 14–30» (5 лиг, лучшая -50%).", d.Reason);
            Assert.Equal("Продать сейчас", Decide.Label(d.Decision));
            Assert.Equal("Купить", Decide.Label(Decision.Buy));
            Assert.Equal("Хранить", Decide.Label(Decision.Store));
        }
    }

    [Fact]
    public void Phase_labels_follow_the_language()
    {
        using (Loc.Use("en"))
        {
            Assert.Equal("day 7–14", Lifecycle.Phases[2].Label);
            Assert.Equal("day 120+", Lifecycle.Phases[^1].Label);
        }
        using (Loc.Use("ru"))
        {
            Assert.Equal("день 7–14", Lifecycle.Phases[2].Label);
            Assert.Equal("день 120+", Lifecycle.Phases[^1].Label);
        }
    }

    [Fact]
    public void Bot_help_lists_the_language_command_in_both_languages()
    {
        using (Loc.Use("en"))
        {
            Assert.StartsWith("<b>exile-ledger</b>: advice only", BotText.Help);
            Assert.Contains("/lang ru|en", BotText.Help);
        }
        using (Loc.Use("ru"))
        {
            Assert.StartsWith("<b>exile-ledger</b>: только советы", BotText.Help);
            Assert.Contains("/lang ru|en", BotText.Help);
        }
    }

    [Fact]
    public void Default_milestones_are_stored_in_english_and_shown_in_the_reader_language()
    {
        Assert.Equal("Campaign done", PlayerProfile.Default.Milestones[0].Label);
        using (Loc.Use("ru"))
        {
            var h = Horizons.Next(PlayerProfile.Default, 5, null)!;
            Assert.Equal("Кампания пройдена (день 10)", h.Label);
            Assert.Equal("Campaign done", Milestone.Stored(Milestone.Display("Campaign done")));
        }
        using (Loc.Use("en"))
            Assert.Equal("Campaign done (day 10)", Horizons.Next(PlayerProfile.Default, 5, null)!.Label);
    }

    [Fact]
    public void Every_hand_kept_non_unique_text_has_a_russian_version()
    {
        using var _ = Loc.Use("ru");
        // Two rule targets are bare item names, which stay in English.
        string[] names = ["Expedition Logbook", "Uncut Skill/Spirit/Support Gems"];
        var texts = NonUnique.Bases.Select(b => b.Why).Concat(NonUnique.Rules.SelectMany(r => new[] { r.AppliesTo, r.Rule })).Distinct().Except(names);
        Assert.All(texts, t => Assert.NotEqual(t, NonUnique.Tr(t)));
    }

    [Fact]
    public void Language_scope_restores_the_previous_one()
    {
        using (Loc.Use("en"))
        {
            using (Loc.Use("ru")) Assert.True(Loc.IsRu);
            Assert.False(Loc.IsRu);
            Assert.Equal("Vendor", Decide.Label(Decision.Vendor));
        }
    }

    [Fact]
    public void Patch_caveat_note_follows_the_language_and_market_keeps_history()
    {
        var c = new PatchCaveat(1, 7, null, CaveatEffect.Market, "Lower base drop chance.", null, null, "1.0.0", "Ниже базовый шанс выпадения.");
        Assert.False(Caveats.DropsHistory(CaveatEffect.Market));
        using (Loc.Use("en"))
        {
            Assert.Equal("Lower base drop chance.", c.LocalNote);
            Assert.Equal("Patch 1.0.0 (market): Lower base drop chance.", Caveats.Text(c));
        }
        using (Loc.Use("ru"))
        {
            Assert.Equal("Ниже базовый шанс выпадения.", c.LocalNote);
            Assert.Equal("Патч 1.0.0 (спрос или предложение): Ниже базовый шанс выпадения.", Caveats.Text(c));
            Assert.Equal("Only English.", (c with { Note = "Only English.", NoteRu = null }).LocalNote);
        }
    }
}
