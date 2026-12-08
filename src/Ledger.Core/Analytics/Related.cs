using System.Text.Json;

namespace Ledger.Core.Analytics;

/// <summary>An item related to another: <paramref name="Direction"/> "leads-to" (the looked-up item unlocks or drops it),
/// "comes-from" (it is unlocked or dropped by the looked-up item's source) or "with" (same group: tiers of one currency,
/// fragments of one boss, items crafters use together). <paramref name="Kind"/> is ITEM, GEM or UNIQUE.</summary>
public sealed record RelatedItem(string Direction, string Kind, string Name, string? BaseType);

/// <summary>
/// Which items go together: fragments and the boss drops they lead to, reliquary keys and their uniques, lineage gem groups,
/// tiered currencies, crafting items used together. Data: Exiled Exchange 2's <c>item-drop.json</c> (MIT, © Alexander
/// Drozdov and contributors; vendored as <c>src/Ledger.App/Data/related-items.json</c> on 2026-12-08, upstream commit
/// 5c10bd2c of 2026-05-28). Entries are "KIND::Name" or "UNIQUE::Name // Base".
/// </summary>
public sealed class RelatedCatalog(IReadOnlyList<(IReadOnlyList<RelatedItem> Query, IReadOnlyList<RelatedItem> Items)> groups)
{
    public static readonly RelatedCatalog Empty = new([]);

    public static RelatedCatalog Parse(string json)
    {
        var raw = JsonSerializer.Deserialize<List<Entry>>(json, new JsonSerializerOptions { PropertyNameCaseInsensitive = true }) ?? [];
        return new(raw.Select(e => ((IReadOnlyList<RelatedItem>)e.Query.Select(x => Item("with", x)).ToList(),
            (IReadOnlyList<RelatedItem>)e.Items.Select(x => Item("leads-to", x)).ToList())).ToList());
    }

    private sealed record Entry(List<string> Query, List<string> Items);

    private static RelatedItem Item(string direction, string s)
    {
        var at = s.IndexOf("::", StringComparison.Ordinal);
        var kind = at > 0 ? s[..at] : "ITEM";
        var rest = at > 0 ? s[(at + 2)..] : s;
        var slash = rest.IndexOf(" // ", StringComparison.Ordinal);
        return slash > 0 ? new(direction, kind, rest[..slash].Trim(), rest[(slash + 4)..].Trim()) : new(direction, kind, rest.Trim(), null);
    }

    /// <summary>Everything related to the item called <paramref name="name"/>, nearest first, each name once.</summary>
    public IReadOnlyList<RelatedItem> For(string name)
    {
        var n = name.Trim();
        bool Is(RelatedItem r) => r.Name.Equals(n, StringComparison.OrdinalIgnoreCase);
        var leads = new List<RelatedItem>();
        var with = new List<RelatedItem>();
        var from = new List<RelatedItem>();
        foreach (var (query, items) in groups)
        {
            if (query.Any(Is))
            {
                leads.AddRange(items);
                with.AddRange(query.Where(q => !Is(q)));
            }
            if (items.Any(Is)) from.AddRange(query.Select(q => q with { Direction = "comes-from" }));
        }
        return leads.Concat(from).Concat(with).Where(r => !Is(r))
            .DistinctBy(r => (r.Name.ToLowerInvariant(), r.BaseType)).ToList();
    }
}
