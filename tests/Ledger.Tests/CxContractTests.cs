using Ledger.Core;
using Ledger.Ingest.Cx;

namespace Ledger.Tests;

/// <summary>Contract tests against real CX responses recorded in tests/fixtures/cx.</summary>
public class CxContractTests
{
    private static byte[] Fixture(string name) => File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "fixtures", "cx", name));

    [Fact]
    public void Empty_first_hour_parses_with_next_change_id_plus_3600()
    {
        var d = CxParser.Parse(Fixture("hour_1733515200_empty.json"));
        Assert.Equal(1733515200 + 3600, d.NextChangeId);
        Assert.Empty(d.Markets);
    }

    [Fact]
    public void Head_404_body_parses_as_empty_with_same_id()
    {
        var d = CxParser.Parse(Fixture("head_404_body.json"));
        Assert.Equal(1796245200, d.NextChangeId);
        Assert.Empty(d.Markets);
    }

    [Theory]
    [InlineData("hour_1764547200.json", 1764547200)]
    [InlineData("hour_1796241600.json", 1796241600)]
    public void Recorded_hours_parse_completely(string file, long hour)
    {
        var d = CxParser.Parse(Fixture(file));
        Assert.Equal(hour + 3600, d.NextChangeId);
        Assert.NotEmpty(d.Markets);
        Assert.Equal(0, d.Skipped);
        Assert.Equal(0, d.NonInteger);
    }

    [Fact]
    public void Canonical_orientation_prices_items_in_anchors()
    {
        var h = new HourId(1796241600);
        var rows = CxParser.Parse(Fixture("hour_1796241600.json")).Markets.Select(m => Canonical.ToCanonical(h, m)).ToList();

        // Anchors are never priced in a non-anchor item.
        Assert.DoesNotContain(rows, r => Anchors.QuotePriority(r.Item) < 3 && Anchors.QuotePriority(r.Quote) == 3);
        // Exalted is never the item side.
        Assert.DoesNotContain(rows, r => r.Item == Anchors.Exalted);
        // Lo price <= hi price whenever both are present.
        Assert.All(rows.Where(r => r.LoItem > 0 && r.HiItem > 0),
            r => Assert.True((double)r.LoQuote / r.LoItem <= (double)r.HiQuote / r.HiItem + 1e-12));
    }

    [Fact]
    public void Divine_in_exalted_matches_reference_snapshot()
    {
        // docs/data-sources.md: Forbidden Rites, hour 1796241600: VWAP 415, band 362–478.
        var h = new HourId(1796241600);
        var div = CxParser.Parse(Fixture("hour_1796241600.json")).Markets
            .Select(m => Canonical.ToCanonical(h, m))
            .Single(r => r.League == "Forbidden Rites" && r.Item == Anchors.Divine && r.Quote == Anchors.Exalted);

        Assert.InRange(div.Vwap!.Value, 414.5, 415.5);
        Assert.Equal(362, (double)div.LoQuote / div.LoItem, 0);
        Assert.Equal(478, (double)div.HiQuote / div.HiItem, 0);
    }

    [Fact]
    public void Vwap_lies_inside_the_executed_band_for_traded_markets()
    {
        var h = new HourId(1796241600);
        var rows = CxParser.Parse(Fixture("hour_1796241600.json")).Markets.Select(m => Canonical.ToCanonical(h, m))
            .Where(r => r.Vwap is not null && r.LoItem > 0 && r.HiItem > 0).ToList();
        Assert.NotEmpty(rows);
        var inside = rows.Count(r => r.Vwap >= (double)r.LoQuote / r.LoItem * 0.999 && r.Vwap <= (double)r.HiQuote / r.HiItem * 1.001);
        Assert.Equal(rows.Count, inside);
    }

    [Fact]
    public void Unknown_fields_and_missing_maps_are_tolerated()
    {
        var json = """
            {"next_change_id": 7200, "new_top_level": {"x": 1}, "markets": [
              {"league": "L", "market_pair": ["Metadata/Items/Foo/NewThing", "Metadata/Items/Currency/CurrencyModValues"],
               "volume_traded": {"Metadata/Items/Foo/NewThing": 2.6}, "brand_new_field": 3},
              {"league": "L", "market_id": "broken"}
            ]}
            """u8;
        var d = CxParser.Parse(json);
        var m = Assert.Single(d.Markets);
        Assert.Equal(1, d.Skipped);
        Assert.Equal(1, d.NonInteger);
        Assert.Equal(3, m.Volume.A);
        Assert.Equal(0, m.Volume.B);
        Assert.Equal("Foo", m.A.Category);
    }

    [Fact]
    public void Private_and_hardcore_leagues_are_classified()
    {
        Assert.True(LeagueNames.IsPrivate("My League (PL12345)"));
        Assert.False(LeagueNames.IsPrivate("Forbidden Rites"));
        Assert.True(LeagueNames.IsHardcore("HC Forbidden Rites"));
        Assert.Equal(LeagueKind.Standard, LeagueNames.Classify("Standard"));
        Assert.Equal(LeagueKind.Challenge, LeagueNames.Classify("Runes of Aldur"));
    }

    [Fact]
    public void Path_layout_and_hour_math()
    {
        Assert.Equal(Path.Combine("cx", "poe2", "2024", "12", "1733515200.json.zst"),
            Ledger.Data.RawStore.RelativePathFor("poe2", HourId.First));
        Assert.Equal(HourId.First, HourId.FromUtc(new DateTime(2024, 12, 6, 20, 59, 0, DateTimeKind.Utc)));
        Assert.Equal("poe2/1733515200", CxClient.PathFor("poe2", HourId.First));
    }
}
