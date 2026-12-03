using System.Text.Json;
using Ledger.App.Api;
using Ledger.App.Telegram;

namespace Ledger.Tests;

/// <summary>Telegram texts built from real API responses (tests/fixtures/*.json).</summary>
public class BotTextTests
{
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);
    private static T Fixture<T>(string name) =>
        JsonSerializer.Deserialize<T>(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "fixtures", name)), Web)!;

    [Fact]
    public void Brief_before_launch_shows_countdown_and_launch_playbook()
    {
        var text = BotText.Brief(Fixture<TodayDto>("today-pending.json"));
        Assert.Contains("starts in", text);
        Assert.Contains("<b>Currency</b>", text);
        Assert.Contains("Unvalidated", text);
        Assert.DoesNotContain("hold.", text); // no "nothing to trade" line before launch
        Assert.True(text.Length < BotText.MaxLength);
    }

    [Fact]
    public void Loot_lists_trusted_sells_only()
    {
        var loot = Fixture<LootDto>("loot-level20.json");
        var text = BotText.Loot(loot);
        Assert.Contains("<b>Uniques</b>", text);
        foreach (var suspect in loot.Uniques.Where(u => u.Suspect is not null)) Assert.DoesNotContain(BotText.H(suspect.Name) + " (", text);
    }

    [Fact]
    public void Long_messages_split_on_lines()
    {
        var html = string.Join('\n', Enumerable.Repeat(new string('x', 100), 100));
        var parts = BotText.Chunks(html).ToList();
        Assert.True(parts.Count >= 3);
        Assert.All(parts, p => Assert.True(p.Length <= BotText.MaxLength + 1));
    }

    [Fact]
    public void Quiet_hours_are_tbilisi_night()
    {
        Assert.True(BotText.QuietHours(new DateTimeOffset(2026, 12, 11, 21, 0, 0, TimeSpan.Zero)));  // 01:00 Tbilisi
        Assert.False(BotText.QuietHours(new DateTimeOffset(2026, 12, 12, 5, 0, 0, TimeSpan.Zero)));  // 09:00 Tbilisi
    }
}

public class TelegramCommandTests
{
    [Theory]
    [InlineData("/hold divine 12", "/hold", "divine 12", null)]
    [InlineData("/Brief@Ledger_Bot", "/brief", "", "ledger_bot")]
    [InlineData("  /level@other_bot 23 ", "/level", "23", "other_bot")]
    [InlineData("/pc\nItem Class: Rings", "/pc", "Item Class: Rings", null)]
    public void Split_returns_command_argument_and_addressed_bot(string text, string cmd, string arg, string? target)
    {
        Assert.Equal((cmd, arg, target), TelegramBot.Split(text));
    }
}
