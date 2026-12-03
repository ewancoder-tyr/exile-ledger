using Ledger.App.Api;

namespace Ledger.Tests;

public class LookupTests
{
    private static DecideRowDto R(string key, string kind, string name, string? baseType = null, string group = "g", double? price = null, double? vol = null) =>
        new(key, kind, null, name, baseType, group, price, null, "Sell", "Sell", "", null, null, null, null, null, null, null, false, null, null, null, null,
            null, null, null, null, null, null, vol);

    private static readonly DecideRowDto[] Rows =
    [
        R("c:1", "currency", "Divine Orb", price: 1, vol: 100000),
        R("c:2", "currency", "Sanguine Diviner", price: 0.01, vol: 1),
        R("c:6", "currency", "Exalted Orb", price: 0.01, vol: 5000),
        R("c:7", "currency", "Greater Exalted Orb", price: 0.1, vol: 50),
        R("c:8", "currency", "Perfect Exalted Orb", price: 1, vol: 500),
        R("u:Astramentis|Stellar Amulet", "unique", "Astramentis", "Stellar Amulet", "amulet", 2),
        R("b:Sinister Quarterstaff|81", "base", "Sinister Quarterstaff", "Sinister Quarterstaff", "Quarterstaves"),
        R("b:Sinister Quarterstaff|", "base", "Sinister Quarterstaff", "Sinister Quarterstaff", "Quarterstaves"),
    ];

    [Fact]
    public void Exact_name_beats_prefix_and_contains()
    {
        var hits = PlayerApi.MatchText(Rows, "exalted orb");
        Assert.Equal("c:6", hits[0].Key);
        Assert.Equal(3, hits.Count);
    }

    [Fact]
    public void Prefix_comes_before_a_name_that_only_contains_the_text()
    {
        var hits = PlayerApi.MatchText(Rows, "divin");
        Assert.Equal(["c:1", "c:2"], hits.Select(h => h.Key));
    }

    [Fact]
    public void Words_match_in_any_order_and_across_base_and_group()
    {
        Assert.Equal("c:8", PlayerApi.MatchText(Rows, "orb perfect")[0].Key);
        Assert.Equal("u:Astramentis|Stellar Amulet", PlayerApi.MatchText(Rows, "stellar amulet")[0].Key);
        Assert.Equal("b:Sinister Quarterstaff|", PlayerApi.MatchText(Rows, "QUARTERSTAFF sinister")[0].Key);
    }

    [Fact]
    public void Blank_or_unknown_text_matches_nothing()
    {
        Assert.Empty(PlayerApi.MatchText(Rows, "   "));
        Assert.Empty(PlayerApi.MatchText(Rows, "zzzz"));
    }
}
