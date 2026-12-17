using System.Text.Json;
using Dapper;
using Ledger.Core;

namespace Ledger.App.Api;

/// <summary>One exchange item priced in all three anchors at once. Unlike the rest of the API, the <c>…InDiv</c>,
/// <c>…InEx</c> and <c>…InChaos</c> fields are always in those currencies, whatever the request's unit: this page exists to
/// show them side by side. <c>Traded24h</c> and <c>Spark</c> are in the request's unit, like everywhere else.</summary>
/// <param name="Chg24hInDiv">Change of its price in Divines over 24 hours (fraction); likewise in Exalted and in Chaos.</param>
/// <param name="MainQuote">The currency it traded against most over 24 hours, and that pair's share of its traded units.</param>
public sealed record ExchangeRowDto(
    int ItemId, string Name, string Category, string? Icon, bool Anchor,
    double PriceInDiv, double PriceInEx, double PriceInChaos,
    double? Chg24hInDiv, double? Chg24hInEx, double? Chg24hInChaos,
    double? Chg7dInDiv, double? Chg7dInEx, double? Chg7dInChaos,
    double Traded24h, long Units24h, int HoursTraded24h, string? MainQuote, double? MainQuoteShare, IReadOnlyList<double> Spark);

/// <summary>"1 <see cref="From"/> = <see cref="Value"/> <see cref="To"/>", with how that rate moved.</summary>
public sealed record ExchangeRateDto(string From, string To, double? Value, double? Chg24h, double? Chg7d);

public sealed record ExchangeDto(LeagueDto League, long? AsOf, IReadOnlyList<ExchangeRateDto> Rates, IReadOnlyList<ExchangeRowDto> Rows);

public sealed partial class Queries
{
    /// <summary>Items traded within this many hours are listed.</summary>
    private const int ExchangeMaxAgeHours = 24 * 3;

    /// <summary>The Currency Exchange page: every recently traded item in Div, Ex and Chaos, cheapest first.</summary>
    public async Task<ExchangeDto?> ExchangeAsync(int leagueId, CancellationToken ct)
    {
        var league = await LeagueAsync(leagueId, ct);
        var asOf = await AsOfAsync(leagueId, ct);
        if (league is null) return null;
        if (asOf is null) return new ExchangeDto(league, null, [], []);
        var at = DateTimeOffset.FromUnixTimeSeconds(asOf.Value).UtcDateTime;

        async Task<ExchangeRateDto> Rate(string index, string from, string to)
        {
            var now = await LatestIndexAsync(leagueId, index, at, ct);
            var day = await LatestIndexAsync(leagueId, index, at.AddHours(-24), ct);
            var week = await LatestIndexAsync(leagueId, index, at.AddDays(-7), ct);
            return new ExchangeRateDto(from, to, now, now is not null && day is > 0 ? now / day - 1 : null, now is not null && week is > 0 ? now / week - 1 : null);
        }
        var rates = new List<ExchangeRateDto>
        {
            await Rate("div_ex", "Divine Orb", "Exalted Orb"),
            await Rate("chaos_div", "Divine Orb", "Chaos Orb"),
            await Rate("chaos_ex", "Chaos Orb", "Exalted Orb"),
        };
        var exPerDiv = rates[0].Value;
        var chaosPerDiv = rates[1].Value;
        if (exPerDiv is not > 0 || chaosPerDiv is not > 0) return new ExchangeDto(league, asOf, rates, []);

        // The site's own rows (in the request's unit) carry the spark and traded value; the three prices come from the stored stats.
        var unitRows = (await ItemsAsync(leagueId, ExchangeMaxAgeHours, ct)).ToDictionary(r => r.ItemId);
        await using var c = await db.OpenAsync(ct);
        var latest = (await c.QueryAsync<LatestRow>(new CommandDefinition($"""
            SELECT {LatestCols}
            FROM item_latest l JOIN item i ON i.id = l.item_id
            WHERE l.league_id = @leagueId AND l.hour >= @minHour
            """, new { leagueId, minHour = at.AddHours(-ExchangeMaxAgeHours) }, cancellationToken: ct))).ToList();
        var icons = (await c.QueryAsync<(int id, string? icon)>(new CommandDefinition(
            "SELECT id, image_url FROM item WHERE id = ANY(@ids)", new { ids = latest.Select(l => l.ItemId).ToArray() }, cancellationToken: ct)))
            .ToDictionary(x => x.id, x => x.icon);
        // The pair each item traded most against over 24 hours.
        var pairs = (await c.QueryAsync<(int item, string? quoteName, string quotePath, long units)>(new CommandDefinition("""
            SELECT m.item_id, q.name, q.path, sum(m.vol_item)::bigint FROM market_hour m JOIN item q ON q.id = m.quote_id
            WHERE m.league_id = @leagueId AND m.hour > @since AND m.hour <= @at AND m.vol_item > 0 GROUP BY 1, 2, 3
            """, new { leagueId, since = at.AddHours(-24), at }, cancellationToken: ct, commandTimeout: 60))).ToLookup(x => x.item);
        var names = latest.ToDictionary(l => l.ItemId, l => l.Name ?? Anchors.NameOf(new ItemPath(l.Path)) ?? new ItemPath(l.Path).Humanized);

        // The anchors are priced from the rates in the header, and every cross change uses the rates' changes, so the page agrees
        // with itself: the Exalted's and the Chaos Orb's changes in Divines are the inverse of the Divine's in them.
        static double? Inverse(double? chg) => chg is { } c && c > -1 ? 1 / (1 + c) - 1 : null;
        var (ex24, ex7) = (Inverse(rates[0].Chg24h), Inverse(rates[0].Chg7d));
        var (chaos24, chaos7) = (Inverse(rates[1].Chg24h), Inverse(rates[1].Chg7d));
        static double? Against(double? itemInDiv, double? anchorInDiv) =>
            itemInDiv is { } i && anchorInDiv is { } a && a > -1 ? (1 + i) / (1 + a) - 1 : null;

        var rows = new List<ExchangeRowDto>();
        foreach (var l in latest)
        {
            if (!unitRows.TryGetValue(l.ItemId, out var u)) continue;
            var s = JsonSerializer.Deserialize<StatJson>(l.Stat, Json)!;
            var isDivine = l.Path == Anchors.Divine.Value;
            var isExalted = l.Path == Anchors.Exalted.Value;
            var isChaos = l.Path == Anchors.Chaos.Value;
            var inDiv = isDivine ? 1 : isExalted ? 1 / exPerDiv.Value : isChaos ? 1 / chaosPerDiv.Value : s.PriceDiv;
            if (!(inDiv > 0)) continue;
            double? d24 = isDivine ? 0 : isExalted ? ex24 : isChaos ? chaos24 : s.Chg24h;
            double? d7 = isDivine ? 0 : isExalted ? ex7 : isChaos ? chaos7 : s.Chg7d;
            var quotes = pairs[l.ItemId].ToList();
            var total = quotes.Sum(q => q.units);
            var top = quotes.Count == 0 ? default : quotes.MaxBy(q => q.units);
            rows.Add(new ExchangeRowDto(l.ItemId, names[l.ItemId], l.Category, icons.GetValueOrDefault(l.ItemId), isDivine || isExalted || isChaos,
                inDiv, isExalted ? 1 : inDiv * exPerDiv.Value, isChaos ? 1 : inDiv * chaosPerDiv.Value,
                d24, isExalted ? 0 : Against(d24, ex24), isChaos ? 0 : Against(d24, chaos24),
                d7, isExalted ? 0 : Against(d7, ex7), isChaos ? 0 : Against(d7, chaos7),
                u.Vol24hDiv, s.Vol24hItem, s.HoursTraded24h,
                total > 0 ? top.quoteName ?? Anchors.NameOf(new ItemPath(top.quotePath)) ?? new ItemPath(top.quotePath).Humanized : null,
                total > 0 ? (double)top.units / total : null, u.Spark));
        }
        return new ExchangeDto(league, asOf, rates, rows.OrderBy(r => r.PriceInEx).ToList());
    }
}
