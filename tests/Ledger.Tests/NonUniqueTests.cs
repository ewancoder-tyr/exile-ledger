using Ledger.Core.Analytics;

namespace Ledger.Tests;

public class NonUniqueTests
{
    [Fact]
    public void Wanted_base_at_high_item_level_is_listed()
    {
        var (d, why) = NonUnique.Verdict("Normal", "Prismatic Ring", 82);
        Assert.Equal(Decision.Sell, d);
        Assert.Contains("Prismatic Ring", why);
    }

    [Fact]
    public void Same_base_below_its_item_level_is_vendored_and_says_why()
    {
        var (d, why) = NonUnique.Verdict("Normal", "Prismatic Ring", 70);
        Assert.Equal(Decision.Vendor, d);
        Assert.Contains("item level 82+", why);
    }

    [Fact]
    public void Base_is_found_inside_a_magic_or_superior_name()
    {
        Assert.Equal("Prismatic Ring", NonUnique.Match("Glowing Prismatic Ring of the Whale", 83)?.BaseType);
        Assert.Equal("Prismatic Ring", NonUnique.Match("Superior Prismatic Ring", 83)?.BaseType);
        Assert.Null(NonUnique.Match("Prismatic Ringmaster", 83)); // whole words only
    }

    [Fact]
    public void Unknown_base_is_vendored()
    {
        Assert.Equal(Decision.Vendor, NonUnique.Verdict("Rare", "Iron Ring", 40).Decision);
        Assert.Null(NonUnique.Match(null, 82));
    }

    [Fact]
    public void Reference_tables_are_filled_and_sourced()
    {
        Assert.True(NonUnique.Bases.Count > 100);
        Assert.All(NonUnique.Bases, b => Assert.False(string.IsNullOrWhiteSpace(b.Source)));
        Assert.NotEmpty(NonUnique.Rules);
    }
}
