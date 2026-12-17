using System.Text.Json;
using Dapper;
using Ledger.Core;
using Ledger.Core.Analytics;
using Ledger.Data;

namespace Ledger.App.Api;

/// <summary>Read-only queries over the precomputed tables. No heavy aggregation over market_hour.</summary>
public sealed partial class Queries(Db db, MarketRepository markets, RawHourRepository rawHours, Ingest.Cx.CxOptions cx, TimeProvider time, CaveatRepository caveatRepo)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private static long Unix(DateTime d) => new DateTimeOffset(DateTime.SpecifyKind(d, DateTimeKind.Utc)).ToUnixTimeSeconds();
    private static long? Unix(DateTime? d) => d is null ? null : Unix(d.Value);

    public async Task<StatusDto> StatusAsync(CancellationToken ct)
    {
        var s = await rawHours.SummaryAsync(cx.Realm, ct);
        var head = HourId.FromUtc(time.GetUtcNow().UtcDateTime).Previous;
        var expected = head - HourId.First + 1;
        return new StatusDto(cx.Realm, Unix(s.LastOk), s.Ok, s.Missing, s.Error, expected,
            Math.Round(100.0 * (s.Ok + s.Missing) / Math.Max(1, expected), 2), time.GetUtcNow().ToUnixTimeSeconds());
    }

    public async Task<IReadOnlyList<LeagueDto>> LeaguesAsync(CancellationToken ct)
    {
        var all = (await markets.LeaguesAsync(ct)).Where(l => !l.Private && l.FirstHour is not null).ToList();
        if (all.Count == 0) return [];
        var newest = all.Max(l => l.LastHour!.Value);
        bool Active(LeagueRow l) => l.LastHour >= newest.AddHours(-48);
        var def = all.Where(l => Active(l) && l.Kind is "challenge" or "event" && !l.Hardcore).MaxBy(l => l.Start)
                  ?? all.Where(l => Active(l) && !l.Hardcore).MaxBy(l => l.Start)
                  ?? all.MaxBy(l => l.LastHour);
        return all
            .OrderByDescending(Active).ThenBy(l => l.Hardcore).ThenByDescending(l => l.Start)
            .Select(l => new LeagueDto(l.Id, l.Name, l.Kind, l.Hardcore, Unix(l.Start), Unix(l.FirstHour), Unix(l.LastHour), Active(l), l.Id == def?.Id, Unix(l.EndUtc)))
            .ToList();
    }

    public async Task<LeagueDto?> LeagueAsync(int id, CancellationToken ct) => (await LeaguesAsync(ct)).FirstOrDefault(l => l.Id == id);

    /// <summary>Newest hour whose derived tables are complete for the league (lags market_hour during backfill).</summary>
    private async Task<long?> AsOfAsync(int leagueId, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return Unix(await c.ExecuteScalarAsync<DateTime?>(new CommandDefinition(
            "SELECT derived_to FROM derive_state WHERE league_id = @leagueId", new { leagueId }, cancellationToken: ct)));
    }

    private sealed class LatestRow
    {
        public int ItemId { get; init; }
        public string Path { get; init; } = "";
        public string? Name { get; init; }
        public string Category { get; init; } = "";
        public bool Mapped { get; init; }
        public DateTime Hour { get; init; }
        public string Stat { get; init; } = "{}";
        public double[] SparkDiv { get; init; } = [];
        public string? SignalsEx { get; init; }
        public string? SignalsChaos { get; init; }
    }

    private sealed record StatJson(
        long Hour, double PriceDiv, double PriceEx, double? Chg1h, double? Chg24h, double? Chg7d, long Vol24hItem, double Vol24hEx,
        int HoursTraded24h, long Stock, double? StockChg24h, double? ZValue, double? Rsi14, double? Ma24hDiv, double? Ma7dDiv, double Confidence);

    private sealed record ExSignals(double? Z, double? Rsi);

    public Task<double?> LatestIndexPublicAsync(int leagueId, string name, CancellationToken ct) => LatestIndexAsync(leagueId, name, null, ct);

    /// <summary>The anchors' rates of the league at (or before) <paramref name="at"/>.</summary>
    private async Task<Rates> RatesAsync(int leagueId, DateTime? at, CancellationToken ct) =>
        new(await LatestIndexAsync(leagueId, "div_ex", at, ct), await LatestIndexAsync(leagueId, "chaos_div", at, ct));

    private const string LatestCols = "l.item_id, i.path, i.name, i.category, i.mapped, l.hour, l.stat::text AS stat, l.spark_div, l.signals_ex::text AS signals_ex, l.signals_chaos::text AS signals_chaos";

    private async Task<double?> LatestIndexAsync(int leagueId, string name, DateTime? at, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<double?>(new CommandDefinition("""
            SELECT value FROM index_hour WHERE league_id = @leagueId AND name = @name AND (@at::timestamptz IS NULL OR hour <= @at)
            ORDER BY hour DESC LIMIT 1
            """, new { leagueId, name, at }, cancellationToken: ct));
    }

    /// <summary>Latest stats per item. Items not traded within <paramref name="maxAgeHours"/> of the league's newest hour are left out.</summary>
    public async Task<IReadOnlyList<ItemRowDto>> ItemsAsync(int leagueId, int maxAgeHours, CancellationToken ct)
    {
        var league = await LeagueAsync(leagueId, ct);
        var asOf = await AsOfAsync(leagueId, ct);
        if (league is null || asOf is null) return [];
        var rates = await RatesAsync(leagueId, null, ct);
        await using var c = await db.OpenAsync(ct);
        var rows = await c.QueryAsync<LatestRow>(new CommandDefinition($"""
            SELECT {LatestCols}
            FROM item_latest l JOIN item i ON i.id = l.item_id
            WHERE l.league_id = @leagueId AND l.hour >= @minHour
            """, new { leagueId, minHour = DateTimeOffset.FromUnixTimeSeconds(asOf.Value - maxAgeHours * 3600L).UtcDateTime }, cancellationToken: ct));
        var list = rows.ToList();
        var divine = list.FirstOrDefault(r => r.Path == Anchors.Divine.Value);
        var chaos = list.FirstOrDefault(r => r.Path == Anchors.Chaos.Value);
        return list.Select(r => ToRow(r, rates, divine, chaos)).ToList();
    }

    /// <param name="divine">The Divine's own latest row: its changes and spark are in Exalted, so they carry the others over to
    /// the Exalt view. RSI and z cannot be carried over: the derive job measures them in Exalted separately.</param>
    /// <param name="chaos">The Chaos Orb's own latest row (changes and spark in Divines), for the Chaos view.</param>
    private static ItemRowDto ToRow(LatestRow r, Rates rates, LatestRow? divine, LatestRow? chaos)
    {
        var s = JsonSerializer.Deserialize<StatJson>(r.Stat, Json)!;
        var path = new ItemPath(r.Path);
        var divEx = rates.ExPerDiv ?? double.NaN;
        if (Unit.IsChaos && rates.ChaosPerDiv is { } chaosDiv && chaosDiv > 0 && double.IsFinite(divEx) && divEx > 0 && chaos is not null)
            return ToChaosRow(r, s, path, divEx, chaosDiv, divine, chaos);
        if (Unit.IsEx && double.IsFinite(divEx) && divEx > 0)
        {
            var isDivine = r.Path == Anchors.Divine.Value;
            var isExalted = r.Path == Anchors.Exalted.Value;
            // The Divine is already measured in Ex; the Exalted Orb itself, constant in Ex, keeps its Divine numbers.
            var asIs = isDivine || isExalted;
            var d = asIs || divine is null ? null : JsonSerializer.Deserialize<StatJson>(divine.Stat, Json);
            double? Chg(double? own, double? div) => asIs ? own : own is { } o && div is { } v ? (1 + o) * (1 + v) - 1 : null;
            var ds = divine?.SparkDiv ?? [];
            // Both sparks are 4-hour steps ending now: line them up from the end.
            var spark = asIs || ds.Length == 0 ? r.SparkDiv
                : r.SparkDiv.Select((v, i) => v * ds[Math.Clamp(ds.Length - r.SparkDiv.Length + i, 0, ds.Length - 1)]).ToArray();
            var sig = r.SignalsEx is { } j ? JsonSerializer.Deserialize<ExSignals>(j, Json) : null;
            return new ItemRowDto(r.ItemId, r.Name ?? Anchors.NameOf(path) ?? path.Humanized, r.Path, r.Category, r.Mapped, s.Hour,
                isExalted ? 1 : s.PriceDiv * divEx, isExalted ? 1 / divEx : s.PriceDiv, Chg(s.Chg1h, d?.Chg1h), Chg(s.Chg24h, d?.Chg24h), Chg(s.Chg7d, d?.Chg7d),
                s.Vol24hEx, s.Vol24hEx / divEx, s.Vol24hItem, s.HoursTraded24h, s.Stock, s.StockChg24h, sig?.Z, sig?.Rsi, s.Confidence, isExalted, spark);
        }
        return new ItemRowDto(r.ItemId, r.Name ?? Anchors.NameOf(path) ?? path.Humanized, r.Path, r.Category, r.Mapped, s.Hour,
            s.PriceDiv, s.PriceEx, s.Chg1h, s.Chg24h, s.Chg7d,
            double.IsFinite(divEx) && divEx > 0 ? s.Vol24hEx / divEx : 0, s.Vol24hEx, s.Vol24hItem, s.HoursTraded24h,
            s.Stock, s.StockChg24h, s.ZValue, s.Rsi14, s.Confidence, r.Path == Anchors.Divine.Value, r.SparkDiv);
    }

    /// <summary>The row in the Chaos view. Changes in Chaos are the item's Div changes against the Chaos Orb's own Div changes;
    /// the Divine (whose stored numbers are in Ex) moves by the inverse of the Chaos Orb's. The Chaos Orb itself, constant in
    /// Chaos, is shown in Exalted (the other unit), through the Divine's Ex numbers.</summary>
    private static ItemRowDto ToChaosRow(LatestRow r, StatJson s, ItemPath path, double divEx, double chaosDiv, LatestRow? divine, LatestRow chaos)
    {
        var isChaos = r.Path == Anchors.Chaos.Value;
        var isDivine = r.Path == Anchors.Divine.Value;
        var cs = JsonSerializer.Deserialize<StatJson>(chaos.Stat, Json);
        var ds = divine is null ? null : JsonSerializer.Deserialize<StatJson>(divine.Stat, Json);
        double? Chg(double? own, double? chaosOwn, double? divineOwn)
        {
            if (isChaos) return own is { } o && divineOwn is { } d ? (1 + o) * (1 + d) - 1 : null; // in Ex: Chaos in Div × Div in Ex
            var inDiv = isDivine ? 0 : own;
            return inDiv is { } x && chaosOwn is { } c && c > -1 ? (1 + x) / (1 + c) - 1 : null;
        }
        var cspark = chaos.SparkDiv;
        double At(double[] a, int len, int i) => a.Length == 0 ? double.NaN : a[Math.Clamp(a.Length - len + i, 0, a.Length - 1)];
        var dspark = divine?.SparkDiv ?? [];
        var spark = isChaos
            ? r.SparkDiv.Select((v, i) => v * At(dspark, r.SparkDiv.Length, i)).ToArray()
            : isDivine
                ? r.SparkDiv.Select((_, i) => At(cspark, r.SparkDiv.Length, i) is var c && c > 0 ? 1 / c : double.NaN).ToArray()
                : r.SparkDiv.Select((v, i) => At(cspark, r.SparkDiv.Length, i) is var c && c > 0 ? v / c : double.NaN).ToArray();
        if (spark.Any(double.IsNaN)) spark = r.SparkDiv;
        var sig = r.SignalsChaos is { } j ? JsonSerializer.Deserialize<ExSignals>(j, Json) : null;
        var priceDiv = isDivine ? 1 : s.PriceDiv;
        return new ItemRowDto(r.ItemId, r.Name ?? Anchors.NameOf(path) ?? path.Humanized, r.Path, r.Category, r.Mapped, s.Hour,
            isChaos ? 1 : priceDiv * chaosDiv, isChaos ? s.PriceEx : priceDiv * divEx,
            Chg(s.Chg1h, cs?.Chg1h, ds?.Chg1h), Chg(s.Chg24h, cs?.Chg24h, ds?.Chg24h), Chg(s.Chg7d, cs?.Chg7d, ds?.Chg7d),
            s.Vol24hEx / divEx * chaosDiv, s.Vol24hEx, s.Vol24hItem, s.HoursTraded24h, s.Stock, s.StockChg24h, sig?.Z, sig?.Rsi, s.Confidence, isChaos, spark);
    }

    /// <param name="minVolDiv">Liquidity bar for gainers/losers, in Div traded per day (scaled to the window).</param>
    public async Task<OverviewDto?> OverviewAsync(int leagueId, double minVolDiv, MoverWindow window, CancellationToken ct)
    {
        var league = await LeagueAsync(leagueId, ct);
        if (league is null) return null;
        var asOf = await AsOfAsync(leagueId, ct);
        if (asOf is not null) league = league with { LastHour = asOf };
        var asOfDt = asOf is null ? (DateTime?)null : DateTimeOffset.FromUnixTimeSeconds(asOf.Value).UtcDateTime;
        var dayAgo = asOfDt?.AddHours(-24);

        async Task<AnchorDto> Anchor(string name, string label, string unit)
        {
            var now = await LatestIndexAsync(leagueId, name, asOfDt, ct);
            var prev = dayAgo is null ? null : await LatestIndexAsync(leagueId, name, dayAgo, ct);
            return new AnchorDto(label, now, now is not null && prev is > 0 ? now / prev - 1 : null, unit);
        }

        var anchors = new List<AnchorDto>
        {
            await Anchor("div_ex", "Divine Orb", "Ex"),
            await Anchor("chaos_div", "Divine Orb", "Chaos"),
            await Anchor("chaos_ex", "Chaos Orb", "Ex"),
            await Anchor("volume_" + Unit.Current, Loc.T("Traded value (last hour)", "Оборот (последний час)"), Unit.Short),
        };

        if (!Unit.IsDiv) minVolDiv = Unit.FromDiv(minVolDiv, await RatesAsync(leagueId, asOfDt, ct));
        var movers = asOf is null ? [] : await MoversAsync(leagueId, asOf.Value, window, ct);
        var liquid = movers.Where(m => m.Stat.Change is not null && Movers.IsLiquid(m.Stat, window, minVolDiv, asOf!.Value)).ToList();
        return new OverviewDto(league, asOf,
            asOf is not null && league.Start is not null ? (asOf - league.Start) / 3600 : null,
            anchors, window.Key, MoverWindow.All.Select(w => w.Key).ToList(), minVolDiv,
            liquid.OrderByDescending(m => m.Stat.Change).Take(10).Select(m => m.Dto).ToList(),
            liquid.OrderBy(m => m.Stat.Change).Take(10).Select(m => m.Dto).ToList(),
            movers.OrderByDescending(m => m.Stat.VolDiv).Take(15).Select(m => m.Dto).ToList());
    }

    private async Task<List<(MoverStat Stat, MoverRowDto Dto)>> MoversAsync(int leagueId, long asOf, MoverWindow window, CancellationToken ct)
    {
        var items = (await ItemsAsync(leagueId, window.Hours, ct)).ToDictionary(i => i.ItemId);
        await using var c = await db.OpenAsync(ct);
        var rows = await c.QueryAsync<(int ItemId, DateTime Hour, double PriceDiv, double PriceEx, long VolItem, double VolEx, double PriceChaos)>(new CommandDefinition("""
            SELECT item_id, hour, price_div, price_ex, vol_item, vol_ex, price_chaos FROM price_hour
            WHERE league_id = @leagueId AND hour > @from AND hour <= @to
            """, new
            {
                leagueId,
                from = DateTimeOffset.FromUnixTimeSeconds(asOf - window.LookbackHours * 3600L).UtcDateTime,
                to = DateTimeOffset.FromUnixTimeSeconds(asOf).UtcDateTime,
            }, cancellationToken: ct));

        var result = new List<(MoverStat, MoverRowDto)>();
        foreach (var g in rows.GroupBy(r => r.ItemId))
        {
            if (!items.TryGetValue(g.Key, out var item)) continue;
            // In the Chaos view the Div column carries Chaos prices: the maths below is the same.
            var obs = g.Select(r => new MoverObs(new DateTimeOffset(DateTime.SpecifyKind(r.Hour, DateTimeKind.Utc)).ToUnixTimeSeconds(),
                Unit.IsChaos ? r.PriceChaos : r.PriceDiv, r.PriceEx, r.VolItem, r.VolEx)).ToList();
            if (Movers.Compute(obs, asOf, window, Unit.IsEx != item.PricedInEx, Unit.IsEx) is not { } s) continue;
            result.Add((s, new MoverRowDto(item.ItemId, item.Name, item.Category, item.PriceDiv, item.PriceEx,
                s.Change, s.VolDiv, s.HoursTraded, item.PricedInEx, item.Spark)));
        }
        return result;
    }

    public static readonly string[] IndexNames = ["div_ex", "chaos_div", "chaos_ex", "volume_div", "volume_ex", "volume_chaos", "markets_active", "markets_listed", "items_traded"];

    public async Task<IReadOnlyList<PointDto>> IndexAsync(int leagueId, string name, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<(DateTime hour, double value)>(new CommandDefinition(
                "SELECT hour, value FROM index_hour WHERE league_id = @leagueId AND name = @name ORDER BY hour",
                new { leagueId, name }, cancellationToken: ct)))
            .Select(p => new PointDto(Unix(p.hour), p.value)).ToList();
    }

    public async Task<CurveDto?> CurveAsync(int leagueId, string series, CancellationToken ct)
    {
        var all = (await markets.LeaguesAsync(ct)).Where(l => !l.Private && l.Start is not null).ToList();
        var target = all.FirstOrDefault(l => l.Id == leagueId);
        if (target is null) return null;

        await using var c = await db.OpenAsync(ct);
        async Task<List<PointDto>> ByAge(LeagueRow l, int bucketH) =>
            (await c.QueryAsync<(long age, double v)>(new CommandDefinition("""
                SELECT (floor(extract(epoch FROM hour - @start) / 3600 / @b) * @b)::bigint AS age,
                       percentile_cont(0.5) WITHIN GROUP (ORDER BY value) AS v
                FROM index_hour WHERE league_id = @id AND name = @series AND hour >= @start
                GROUP BY 1 ORDER BY 1
                """, new { id = l.Id, series, start = l.Start!.Value, b = bucketH }, cancellationToken: ct)))
            .Select(p => new PointDto(p.age, p.v)).ToList();

        var current = await ByAge(target, 1);
        var envelope = (await c.QueryAsync<(int age, double median, double lo, double hi, short n)>(new CommandDefinition("""
            SELECT age_h, median, lo, hi, n FROM league_curve
            WHERE target_league_id = @leagueId AND series = @series ORDER BY age_h
            """, new { leagueId, series }, cancellationToken: ct)))
            .Select(e => new EnvelopePointDto(e.age, e.median, e.lo, e.hi, e.n)).ToList();

        var past = new List<LeagueSeriesDto>();
        foreach (var l in all.Where(e => e.Kind is "challenge" or "event" && e.Id != target.Id && e.Hardcore == target.Hardcore && e.Start < target.Start))
            past.Add(new LeagueSeriesDto(l.Id, l.Name, await ByAge(l, 6)));

        return new CurveDto(series, target.LastHour is null ? null : (long)(target.LastHour.Value - target.Start!.Value).TotalHours,
            current, envelope, past);
    }

    private static string NumeraireSuffix(string numeraire) => numeraire switch
    {
        "ex" => "ex",
        "chaos" => "chaos",
        _ => "div",
    };

    public async Task<IReadOnlyList<CandleDto>> CandlesAsync(int leagueId, int itemId, string interval, string numeraire, CancellationToken ct)
    {
        var n = NumeraireSuffix(numeraire);
        await using var c = await db.OpenAsync(ct);
        if (interval == "1h")
            return (await c.QueryAsync<(DateTime hour, double p, long vi, double ve, long st)>(new CommandDefinition($"""
                    SELECT hour, price_{n}, vol_item, vol_ex, stock_item FROM price_hour
                    WHERE league_id = @leagueId AND item_id = @itemId ORDER BY hour
                    """, new { leagueId, itemId }, cancellationToken: ct)))
                .Select(r => new CandleDto(Unix(r.hour), r.p, r.p, r.p, r.p, r.vi, r.ve, r.st)).ToList();

        var iv = interval == "1d" ? "1d" : "4h";
        return (await c.QueryAsync<(DateTime ts, double o, double h, double l, double cl, long vi, double ve, long st)>(new CommandDefinition($"""
                SELECT ts, o_{n}, h_{n}, l_{n}, c_{n}, vol_item, vol_ex, stock_item FROM candle
                WHERE league_id = @leagueId AND item_id = @itemId AND interval = @iv ORDER BY ts
                """, new { leagueId, itemId, iv }, cancellationToken: ct)))
            .Select(r => new CandleDto(Unix(r.ts), r.o, r.h, r.l, r.cl, r.vi, r.ve, r.st)).ToList();
    }

    public async Task<IReadOnlyList<StatPointDto>> StatsAsync(int leagueId, int itemId, CancellationToken ct)
    {
        var anchors = await DivineIdAsync(ct);
        if (Unit.IsEx && itemId != await ExaltedIdAsync(ct)) return await StatsInExAsync(leagueId, itemId, ct);
        if (Unit.IsChaos) return await StatsInChaosAsync(leagueId, itemId, itemId == await ChaosIdAsync(ct), ct);
        var useEx = itemId == anchors;
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<(DateTime hour, double pd, double pe, double? ma24, double? ma7, double? rsi, double? z)>(new CommandDefinition("""
                SELECT hour, price_div, price_ex, ma_24h_div, ma_7d_div, rsi_14, z_value FROM item_stat
                WHERE league_id = @leagueId AND item_id = @itemId ORDER BY hour
                """, new { leagueId, itemId }, cancellationToken: ct)))
            .Select(r => new StatPointDto(Unix(r.hour), useEx ? r.pe : r.pd, r.ma24, r.ma7, r.rsi, r.z)).ToList();
    }

    /// <summary>At most this many traded hours are read for an item's indicators in Ex (about four months).</summary>
    private const int MaxStatHours = 3000;

    /// <summary>The same indicators measured in Exalted. Only the Div ones are stored, so this one item's are computed here.</summary>
    private async Task<IReadOnlyList<StatPointDto>> StatsInExAsync(int leagueId, int itemId, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        var obs = (await c.QueryAsync<(DateTime hour, double pd, double pe, long vi, double ve, long st, double conf)>(new CommandDefinition("""
                SELECT hour, price_div, price_ex, vol_item, vol_ex, stock_item, confidence::float8 FROM price_hour
                WHERE league_id = @leagueId AND item_id = @itemId AND price_ex > 0 ORDER BY hour DESC LIMIT @max
                """, new { leagueId, itemId, max = MaxStatHours }, cancellationToken: ct)))
            .Reverse().Select(r => new SeriesObs(Unix(r.hour), r.pd, r.pe, r.vi, r.ve, r.st, r.conf)).ToList();
        return Indicators.Compute(obs, 0, useEx: true)
            .Select(s => new StatPointDto(s.Hour, s.PriceEx, s.Ma24hDiv, s.Ma7dDiv, s.Rsi14, s.ZValue)).ToList();
    }

    /// <summary>The same indicators measured in Chaos (the Chaos Orb itself in Exalted), computed here like the Ex ones.</summary>
    private async Task<IReadOnlyList<StatPointDto>> StatsInChaosAsync(int leagueId, int itemId, bool isChaos, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        var obs = (await c.QueryAsync<(DateTime hour, double pc, double pe, long vi, double ve, long st, double conf)>(new CommandDefinition("""
                SELECT hour, price_chaos, price_ex, vol_item, vol_ex, stock_item, confidence::float8 FROM price_hour
                WHERE league_id = @leagueId AND item_id = @itemId AND price_chaos > 0 ORDER BY hour DESC LIMIT @max
                """, new { leagueId, itemId, max = MaxStatHours }, cancellationToken: ct)))
            .Reverse().Select(r => new SeriesObs(Unix(r.hour), isChaos ? r.pe : r.pc, r.pe, r.vi, r.ve, r.st, r.conf)).ToList();
        return Indicators.Compute(obs, 0)
            .Select(s => new StatPointDto(s.Hour, s.PriceDiv, s.Ma24hDiv, s.Ma7dDiv, s.Rsi14, s.ZValue)).ToList();
    }

    private async Task<int?> ChaosIdAsync(CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<int?>(new CommandDefinition("SELECT id FROM item WHERE path = @p", new { p = Anchors.Chaos.Value }, cancellationToken: ct));
    }

    private async Task<int?> ExaltedIdAsync(CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<int?>(new CommandDefinition("SELECT id FROM item WHERE path = @p", new { p = Anchors.Exalted.Value }, cancellationToken: ct));
    }

    private async Task<int?> DivineIdAsync(CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<int?>(new CommandDefinition("SELECT id FROM item WHERE path = @p", new { p = Anchors.Divine.Value }, cancellationToken: ct));
    }

    public async Task<ItemDetailDto?> ItemAsync(int leagueId, int itemId, CancellationToken ct)
    {
        var rates = await RatesAsync(leagueId, null, ct);
        await using var c = await db.OpenAsync(ct);
        var latest = await c.QuerySingleOrDefaultAsync<LatestRow>(new CommandDefinition($"""
            SELECT {LatestCols}
            FROM item_latest l JOIN item i ON i.id = l.item_id WHERE l.league_id = @leagueId AND l.item_id = @itemId
            """, new { leagueId, itemId }, cancellationToken: ct));
        if (latest is null) return null;
        var meta = await c.QuerySingleAsync<(string? image, DateTime first)>(new CommandDefinition(
            "SELECT image_url, first_seen_hour FROM item WHERE id = @itemId", new { itemId }, cancellationToken: ct));

        // Direct pairs in the item's last traded day (PK prefix lookup on market_hour).
        var quotes = (await c.QueryAsync<(int quoteId, string quotePath, string? quoteName, DateTime hour, long vi, long vq, long li, long lq, long hi, long hq, long vol24, long stock)>(
            new CommandDefinition("""
                WITH recent AS (
                  SELECT m.*, sum(vol_item) OVER (PARTITION BY quote_id) AS vol24,
                         row_number() OVER (PARTITION BY quote_id ORDER BY hour DESC) AS rn
                  FROM market_hour m
                  WHERE league_id = @leagueId AND item_id = @itemId AND hour > @since AND vol_item > 0)
                SELECT r.quote_id, q.path, q.name, r.hour, r.vol_item, r.vol_quote, r.lo_item, r.lo_quote, r.hi_item, r.hi_quote, r.vol24, r.stock_item_hi
                FROM recent r JOIN item q ON q.id = r.quote_id WHERE rn = 1 ORDER BY r.vol24 DESC
                """, new { leagueId, itemId, since = latest.Hour.AddHours(-24) }, cancellationToken: ct)))
            .Select(q => new QuoteDto(q.quoteId, q.quoteName ?? Anchors.NameOf(new ItemPath(q.quotePath)) ?? new ItemPath(q.quotePath).Humanized,
                Unix(q.hour), (double)q.vq / q.vi,
                q.li > 0 ? (double)q.lq / q.li : 0, q.hi > 0 ? (double)q.hq / q.hi : 0, q.vol24, q.stock))
            .ToList();

        // The unit the charts start in: the view's, except for the yardstick itself, which would be a flat line at 1.
        var isYardstick = latest.Path == Unit.Yardstick(Anchors.Divine, Anchors.Exalted, Anchors.Chaos).Value;
        async Task<LatestRow?> Anchor(ItemPath p) => await c.QuerySingleOrDefaultAsync<LatestRow>(new CommandDefinition($"""
            SELECT {LatestCols} FROM item_latest l JOIN item i ON i.id = l.item_id
            WHERE l.league_id = @leagueId AND i.path = @p
            """, new { leagueId, p = p.Value }, cancellationToken: ct));
        var divine = Unit.IsDiv ? null : await Anchor(Anchors.Divine);
        var chaos = Unit.IsChaos ? await Anchor(Anchors.Chaos) : null;
        // The unit the charts start in, as a numeraire: the view's own, or the other one for the yardstick itself.
        var pricedIn = isYardstick ? Unit.OtherCode : Unit.Current;
        return new ItemDetailDto(ToRow(latest, rates, divine, chaos), meta.image, Unix(meta.first), pricedIn, quotes);
    }

    // ---- Lifecycle ----

    private static IReadOnlyList<PhaseDto> PhaseDtos() =>
        Core.Analytics.Lifecycle.Phases.Select(p => new PhaseDto(p.Index, p.Label, p.FromDay, p.ToDay)).ToList();

    public async Task<LifecycleDto> LifecycleAsync(bool hardcore, CancellationToken ct) => await LifecycleCoreAsync(hardcore, null, ct);

    // ---- Backtest: how good past predictions were ----

    private static readonly System.Text.Json.JsonSerializerOptions StatsJson = new() { PropertyNameCaseInsensitive = true };

    private static string Pct(double? v) => v is { } x ? x.ToString("+0%;-0%;0%", System.Globalization.CultureInfo.InvariantCulture) : "—";
    private static string Share(double? v) => v is { } x ? x.ToString("0%", System.Globalization.CultureInfo.InvariantCulture) : "—";

    /// <summary>A hit rate: "3 of 5" on small samples (a percentage would overstate them), else "78%".</summary>
    private static string Rate(double? share, int n) =>
        share is not { } x ? "—" : n < 20 ? Loc.T($"{Math.Round(x * n):0} of {n}", $"{Math.Round(x * n):0} из {n}") : x.ToString("0%", System.Globalization.CultureInfo.InvariantCulture);

    private static string SpanLabel(int phase) => phase < 0 ? "all" : Lifecycle.Phases[phase].Label;

    private static AccuracyDto ToAccuracy(string kind, string mode, int from, int to, BacktestStats s)
    {
        string text;
        if (Loc.IsRu)
        {
            var whatRu = kind == "unique" ? "по уникальным (запрашиваемые цены)" : "по предметам";
            var spanRu = from < 0 ? "по всем периодам" : $"для периода {SpanLabel(from)} → {SpanLabel(to)}";
            text = s.Predictions == 0
                ? $"Проверенных прогнозов {whatRu} {spanRu} пока нет."
                : $"Проверено на {s.Leagues} {Loc.Plural(s.Leagues, "прошлой лиге", "прошлых лигах", "прошлых лигах")} ({s.Predictions:N0} прогнозов {whatRu} {spanRu}): направление верно в {Rate(s.DirectionHit, s.Predictions)}"
                  + (s.Confident > 0 ? $", в {Rate(s.ConfidentHit, s.Confident)} для уверенных, по которым действует совет" : "")
                  + $". 80% исходов легли между {Pct(s.ErrP10)} и {Pct(s.ErrP90)} от прогнозной цены; лишь {Share(s.Coverage)} — внутри собственного диапазона прошлых лиг."
                  + (s.Picks > 0 ? $" Покупки окупились в {Rate(s.PickHit, s.Picks)} (медиана {Pct(s.PickMedianGain)} после издержек, худшая {Pct(s.PickWorstGain)})." : "")
                  + (s.Sells > 0 ? $" Продажи были верны в {Rate(s.SellHit, s.Sells)}." : "")
                  + (s.HoldSwitches > 0 ? $" «Держать X вместо {Unit.One}» было лучше {Unit.One} в {s.HoldSwitchWins} из {s.HoldSwitches} проверок." : "");
        }
        else
        {
            var what = kind == "unique" ? "unique (asking prices)" : "item";
            var span = from < 0 ? "over all spans" : $"for {SpanLabel(from)} → {SpanLabel(to)}";
            text = s.Predictions == 0
                ? $"No checked {what} predictions {span} yet."
                : $"Checked on {s.Leagues} past leagues ({s.Predictions:N0} {what} predictions {span}): the direction was right {Rate(s.DirectionHit, s.Predictions)}"
                  + (s.Confident > 0 ? $", {Rate(s.ConfidentHit, s.Confident)} for the confident ones the advice acts on" : "")
                  + $". 80% of outcomes landed between {Pct(s.ErrP10)} and {Pct(s.ErrP90)} of the predicted price; only {Share(s.Coverage)} inside the past leagues' own range."
                  + (s.Picks > 0 ? $" Buy picks paid off {Rate(s.PickHit, s.Picks)} (median {Pct(s.PickMedianGain)} after costs, worst {Pct(s.PickWorstGain)})." : "")
                  + (s.Sells > 0 ? $" Sell picks were right {Rate(s.SellHit, s.Sells)}." : "")
                  + (s.HoldSwitches > 0 ? $" \"Hold X instead of {Unit.Plural}\" beat {Unit.Plural} in {s.HoldSwitchWins} of {s.HoldSwitches} checks." : "");
        }
        return new AccuracyDto(kind, mode, SpanLabel(from), SpanLabel(to), s.Predictions, s.Leagues, s.DirectionHit, s.Confident, s.ConfidentHit,
            s.Coverage, s.ErrP10, s.ErrMedian, s.ErrP90, s.MedianAbsError, s.Picks, s.PickHit, s.PickMedianGain, s.PickWorstGain,
            s.Sells, s.SellHit, s.SellMedianSaved, s.CurrencyCalls, s.CurrencyHit, s.HoldSwitches, s.HoldSwitchWins, s.HoldSwitchMedianNet, text);
    }

    /// <summary>The leave-one-league-out track record for one kind and span, or null when the backtest has not run.</summary>
    public async Task<AccuracyDto?> AccuracyAsync(string kind, int from, int to, CancellationToken ct, string mode = "loo")
    {
        await using var c = await db.OpenAsync(ct);
        var json = await c.ExecuteScalarAsync<string?>(new CommandDefinition(
            "SELECT stats::text FROM backtest_summary WHERE unit = @unit AND kind = @kind AND mode = @mode AND from_phase = @f AND to_phase = @t",
            new { unit = Unit.Current, kind, mode, f = (short)from, t = (short)to }, cancellationToken: ct));
        return json is null ? null : ToAccuracy(kind, mode, from, to, System.Text.Json.JsonSerializer.Deserialize<BacktestStats>(json, StatsJson)!);
    }

    public async Task<BacktestDto> BacktestAsync(CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        var rows = (await c.QueryAsync<(string kind, string mode, short f, short t, string stats, DateTime at)>(new CommandDefinition(
            "SELECT kind, mode, from_phase, to_phase, stats::text, computed_at FROM backtest_summary WHERE unit = @unit ORDER BY kind, mode, from_phase, to_phase",
            new { unit = Unit.Current },
            cancellationToken: ct))).ToList();
        var leagues = (await c.QueryAsync<string>(new CommandDefinition("""
            SELECT l.name FROM league l JOIN (SELECT DISTINCT league_id FROM backtest_prediction WHERE mode = 'loo' AND unit = @unit) p ON p.league_id = l.id
            ORDER BY coalesce(l.start_utc, l.first_hour)
            """, new { unit = Unit.Current }, cancellationToken: ct))).ToList();
        var method = Loc.T("Each past league is predicted from the other past leagues only (\"loo\"), or only from leagues that "
            + "started before it (\"forward\": what we would really have known, fewer leagues), using exactly the rules the site uses now. "
            + "Prices are each phase's typical (median) price, in " + Unit.Plural + "; picks pay buying and selling costs. Few leagues: "
            + "these are rough rates, and 1.0 may behave differently from all of them.",
            "Каждая прошлая лига предсказывается только по остальным прошлым лигам («loo», без одной лиги) или только по лигам, "
            + "начавшимся раньше неё («вперёд»: то, что мы действительно знали бы, лиг меньше), ровно по тем правилам, что сайт применяет сейчас. "
            + "Цены — типичная (медианная) цена каждой фазы в " + Unit.One + "; покупки и продажи платят издержки. Лиг мало: "
            + "это грубые оценки, и 1.0 может вести себя иначе, чем все они.");
        return new BacktestDto(rows.Count == 0 ? null : Unix(rows.Max(r => r.at)), leagues, method,
            rows.Select(r => ToAccuracy(r.kind, r.mode, r.f, r.t, System.Text.Json.JsonSerializer.Deserialize<BacktestStats>(r.stats, StatsJson)!)).ToList());
    }

    /// <summary>One item's checked predictions (kind "currency": item id; "unique": poe2scout ids of that name and base).</summary>
    public async Task<ItemTrackDto?> ItemTrackAsync(string kind, int[] ids, string name, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        var rows = (await c.QueryAsync<(string league, int league_id, short f, short t, double pred, double lo, double hi, short n, float agree, double actual)>(new CommandDefinition("""
            SELECT l.name, l.id, p.from_phase, p.to_phase, p.predicted, p.lo, p.hi, p.n, p.agree, p.actual
            FROM backtest_prediction p JOIN league l ON l.id = p.league_id
            WHERE p.unit = @unit AND p.kind = @kind AND p.mode = 'loo' AND p.item_id = ANY(@ids)
            ORDER BY p.from_phase, p.to_phase, coalesce(l.start_utc, l.first_hour)
            """, new { unit = Unit.Current, kind, ids }, cancellationToken: ct))).ToList();
        var preds = rows.Select(r => new BacktestPrediction(BacktestMode.LeaveOneOut, r.league_id, 0, r.f, r.t, r.pred, r.lo, r.hi, r.n, r.agree, r.actual)).ToList();
        var picks = kind != "currency" ? [] : (await c.QueryAsync<(string league, short f, short t, string list, string side, double exp, double actual, double gain)>(new CommandDefinition("""
            SELECT l.name, p.from_phase, p.to_phase, p.list, p.side, p.expected, p.actual, p.gain
            FROM backtest_pick p JOIN league l ON l.id = p.league_id
            WHERE p.unit = @unit AND p.mode = 'loo' AND p.item_id = ANY(@ids) ORDER BY p.from_phase, p.to_phase, coalesce(l.start_utc, l.first_hour)
            """, new { unit = Unit.Current, ids }, cancellationToken: ct))).ToList();
        if (rows.Count == 0 && picks.Count == 0) return null;
        var points = rows.Zip(preds, (r, p) => new TrackPointDto(r.league, SpanLabel(r.f), SpanLabel(r.t), r.pred, r.lo, r.hi, r.n, r.agree, r.actual,
            p.Confident, p.DirectionRight, p.InRange, p.Error)).ToList();
        var bySpan = preds.GroupBy(p => (p.From, p.To)).Select(g => ToAccuracy(kind, "loo", g.Key.From, g.Key.To, Backtest.Summarize(g.ToList(), [], []))).ToList();
        return new ItemTrackDto(kind, name, points, bySpan,
            picks.Select(p => new TrackPickDto(p.league, SpanLabel(p.f), SpanLabel(p.t), p.list, p.side, p.exp, p.actual, p.gain,
                p.side == "buy" ? p.actual > 0 : p.actual < 0)).ToList());
    }

    public async Task<ItemTrackDto?> CurrencyTrackAsync(int itemId, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        var name = await c.ExecuteScalarAsync<string?>(new CommandDefinition("SELECT coalesce(name, path) FROM item WHERE id = @itemId", new { itemId }, cancellationToken: ct));
        return name is null ? null : await ItemTrackAsync("currency", [itemId], name, ct);
    }

    public async Task<ItemTrackDto?> UniqueTrackAsync(string name, string? baseType, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        var ids = (await c.QueryAsync<int>(new CommandDefinition(
            "SELECT scout_id FROM scout_unique WHERE lower(name) = lower(@name) AND (@baseType::text IS NULL OR lower(base_type) = lower(@baseType))",
            new { name, baseType }, cancellationToken: ct))).ToArray();
        return ids.Length == 0 ? null : await ItemTrackAsync("unique", ids, name, ct);
    }

    /// <summary>Daily curves of one item in every official league (past ones and the current one) by league day, and
    /// the past-league band. Leagues are those with lifecycle data, plus the current default league.</summary>
    public async Task<LeagueCurvesDto?> LeagueCurvesAsync(int itemId, bool hardcore, CancellationToken ct)
    {
        var leagues = await LeaguesAsync(ct);
        var current = leagues.FirstOrDefault(l => l.IsDefault && l.Hardcore == hardcore);
        await using var c = await db.OpenAsync(ct);
        var name = await c.ExecuteScalarAsync<string?>(new CommandDefinition("SELECT coalesce(name, path) FROM item WHERE id = @itemId", new { itemId }, cancellationToken: ct));
        if (name is null) return null;
        var past = (await c.QueryAsync<int>(new CommandDefinition("""
            SELECT DISTINCT v.league_id FROM lifecycle_value v JOIN league l ON l.id = v.league_id WHERE l.hardcore = @hardcore
            """, new { hardcore }, cancellationToken: ct))).ToHashSet();
        var ids = past.Concat(current is null ? [] : [current.Id]).Distinct().ToArray();
        var rows = (await c.QueryAsync<(int league, int day, double pd, double pe, int hours, double pc)>(new CommandDefinition("""
            SELECT p.league_id, floor(extract(epoch FROM p.hour - coalesce(l.start_utc, l.first_hour)) / 86400)::int AS day,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY p.price_div), percentile_cont(0.5) WITHIN GROUP (ORDER BY p.price_ex),
                   count(*) FILTER (WHERE p.vol_item > 0)::int, percentile_cont(0.5) WITHIN GROUP (ORDER BY p.price_chaos)
            FROM price_hour p JOIN league l ON l.id = p.league_id
            WHERE p.item_id = @itemId AND p.league_id = ANY(@ids) AND p.price_div > 0
            GROUP BY 1, 2 HAVING floor(extract(epoch FROM min(p.hour) - min(coalesce(l.start_utc, l.first_hour))) / 86400) >= 0
            ORDER BY 1, 2
            """, new { itemId, ids }, cancellationToken: ct, commandTimeout: 120))).ToList();
        var byLeague = rows.GroupBy(r => r.league).ToDictionary(g => g.Key, g => g.Select(r =>
        {
            var (y, o, _) = Unit.Rotate(r.pd, r.pe, r.pc);
            return new DayPoint(r.day, y, o, r.hours);
        }).ToList());
        var curves = new List<LeagueCurveDto>();
        foreach (var l in leagues.Where(l => byLeague.ContainsKey(l.Id)).OrderBy(l => l.Start))
        {
            var pts = byLeague[l.Id];
            var start = LeagueCurves.StartLevel(pts);
            curves.Add(new LeagueCurveDto(l.Id, l.Name, l.Id == current?.Id, l.Start ?? 0, start,
                pts.Select(p => new CurvePointDto(p.Day, p.PriceDiv, p.PriceEx, start is > 0 ? p.PriceDiv / start : null, p.HoursTraded)).ToList()));
        }
        var band = LeagueCurves.Band(byLeague.Where(kv => kv.Key != current?.Id && past.Contains(kv.Key)).Select(kv => (IReadOnlyList<DayPoint>)kv.Value).ToList());
        double? today = current is { Start: { } cs, LastHour: { } lh } ? (lh - cs) / 86400.0 : null;
        return new LeagueCurvesDto(itemId, name, today, curves, band.Select(b => new BandPointDto(b.Day, b.Median, b.Lo, b.Hi, b.N)).ToList());
    }

    public async Task<LifecycleItemDto> LifecycleItemAsync(int itemId, bool hardcore, CancellationToken ct)
    {
        var dto = await LifecycleCoreAsync(hardcore, itemId, ct);
        var row = dto.Items.FirstOrDefault();
        if (row is null) return new LifecycleItemDto(null, dto.Phases, []);
        await using var c = await db.OpenAsync(ct);
        var rows = await c.QueryAsync<(int leagueId, string name, DateTime? startUtc, DateTime? firstHour, short phase, double pd, double pe, double vol, int hours, string? suspect, double pc)>(new CommandDefinition("""
            SELECT l.id, l.name, l.start_utc, l.first_hour, v.phase, v.price_div, v.price_ex, v.vol_div, v.hours_traded, v.suspect, v.price_chaos
            FROM lifecycle_value v JOIN league l ON l.id = v.league_id
            WHERE v.item_id = @itemId AND l.hardcore = @hardcore ORDER BY l.first_hour, v.phase
            """, new { itemId, hardcore }, cancellationToken: ct));
        var per = rows.GroupBy(r => (r.leagueId, r.name, start: r.startUtc ?? r.firstHour))
            .Select(g => new LeagueLifecycleDto(g.Key.leagueId, g.Key.name, g.Key.start is null ? 0 : Unix(g.Key.start.Value),
                g.Select(r =>
                {
                    var (y, o, _) = Unit.Rotate(r.pd, r.pe, r.pc);
                    return new LeaguePhaseValueDto(r.phase, y, o, r.pd > 0 ? r.vol * y / r.pd : 0, r.hours, r.suspect);
                }).ToList()))
            .ToList();
        return new LifecycleItemDto(row, dto.Phases, per);
    }

    private async Task<LifecycleDto> LifecycleCoreAsync(bool hardcore, int? onlyItem, CancellationToken ct)
    {
        var leagues = await LeaguesAsync(ct);
        var current = leagues.FirstOrDefault(l => l.IsDefault && l.Hardcore == hardcore)
                      ?? leagues.Where(l => l.Active && l.Hardcore == hardcore && l.Kind is "challenge" or "event").MaxBy(l => l.Start);
        double? ageDays = current is { Start: not null, LastHour: not null } ? (current.LastHour.Value - current.Start.Value) / 86400.0 : null;

        await using var c = await db.OpenAsync(ct);
        var used = (await c.QueryAsync<string>(new CommandDefinition("""
            SELECT l.name FROM league l WHERE l.hardcore = @hardcore AND EXISTS (SELECT 1 FROM lifecycle_value v WHERE v.league_id = l.id)
            ORDER BY l.first_hour
            """, new { hardcore }, cancellationToken: ct))).ToList();
        var divineId = await c.ExecuteScalarAsync<int?>(new CommandDefinition("SELECT id FROM item WHERE path = @p", new { p = Anchors.Divine.Value }, cancellationToken: ct));

        var items = (await c.QueryAsync<(int id, string path, string? name, string category)>(new CommandDefinition("""
            SELECT i.id, i.path, i.name, i.category FROM item i
            WHERE EXISTS (SELECT 1 FROM lifecycle_agg a WHERE a.item_id = i.id AND a.hardcore = @hardcore) AND (@onlyItem::int IS NULL OR i.id = @onlyItem)
            """, new { hardcore, onlyItem }, cancellationToken: ct))).ToDictionary(x => x.id);
        var levels = (await c.QueryAsync<(int item, short phase, double mi, double lo, double hi, double md, double me, short n)>(new CommandDefinition("""
            SELECT item_id, phase, median_idx, lo_idx, hi_idx, median_div, median_ex, n FROM lifecycle_agg
            WHERE hardcore = @hardcore AND (@onlyItem::int IS NULL OR item_id = @onlyItem)
            """, new { hardcore, onlyItem }, cancellationToken: ct))).ToLookup(x => x.item);
        if (!Unit.IsDiv)
        {
            // The stored index is on Div prices (except the Divine's): rebuild it in the unit. The yardstick itself is indexed in
            // the other unit (Exalted in Div, Chaos in Ex).
            var yardId = Unit.IsEx ? await ExaltedIdAsync(ct) : await ChaosIdAsync(ct);
            levels = (await c.QueryAsync<(int league, int item, short phase, double pd, double pe, double vol, int hours, string? suspect, double pc)>(new CommandDefinition("""
                    SELECT v.league_id, v.item_id, v.phase, v.price_div, v.price_ex, v.vol_div, v.hours_traded, v.suspect, v.price_chaos
                    FROM lifecycle_value v JOIN league l ON l.id = v.league_id
                    WHERE l.hardcore = @hardcore AND (@onlyItem::int IS NULL OR v.item_id = @onlyItem)
                    """, new { hardcore, onlyItem }, cancellationToken: ct)))
                .GroupBy(v => v.item)
                .SelectMany(g => Core.Analytics.Lifecycle.Aggregate(g.GroupBy(v => v.league).Select(l => (IReadOnlyList<PhaseValue>)l
                        .Select(v => new PhaseValue(v.phase, v.pd, v.pe, v.vol, v.hours, v.suspect, v.pc).InUnit()).ToList()).ToList(), useEx: g.Key == yardId)
                    .Select(a => (item: g.Key, phase: (short)a.Phase, mi: a.MedianIndex, lo: a.LoIndex, hi: a.HiIndex, md: a.MedianDiv, me: a.MedianEx, n: (short)a.N)))
                .ToLookup(x => x.item);
            divineId = yardId;
        }
        // Primary unit first, then the other one.
        var (u, o, agreeCol) = Unit.IsEx ? ("ex", "div", "agree_ex") : Unit.IsChaos ? ("chaos", "ex", "agree_chaos") : ("div", "ex", "agree");
        var moves = (await c.QueryAsync<(int item, short f, short t, double md, double lo, double hi, double me, double loEx, double hiEx, short n, float agree, short excluded)>(new CommandDefinition($"""
            SELECT item_id, from_phase, to_phase, median_{u}, lo_{u}, hi_{u}, median_{o}, lo_{o}, hi_{o}, n, {agreeCol}, excluded FROM lifecycle_move
            WHERE hardcore = @hardcore AND (@onlyItem::int IS NULL OR item_id = @onlyItem)
            """, new { hardcore, onlyItem }, cancellationToken: ct))).ToLookup(x => x.item);
        var vol = (await c.QueryAsync<(int item, double perDay)>(new CommandDefinition("""
            SELECT v.item_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY v.vol_div / greatest(1, v.hours_traded / 24.0))
            FROM lifecycle_value v JOIN league l ON l.id = v.league_id
            WHERE l.hardcore = @hardcore AND (@onlyItem::int IS NULL OR v.item_id = @onlyItem) GROUP BY v.item_id
            """, new { hardcore, onlyItem }, cancellationToken: ct))).ToDictionary(x => x.item, x => x.perDay);
        if (!Unit.IsDiv && current is not null)
        {
            // Past volumes at today's rate: the same scale as the liquidity rule they are compared with.
            var rate = Unit.PerDiv(await RatesAsync(current.Id, null, ct));
            vol = vol.ToDictionary(x => x.Key, x => x.Value * rate);
        }

        var rows = new List<LifecycleRowDto>();
        foreach (var (id, it) in items)
        {
            var lv = levels[id].OrderBy(x => x.phase).Select(x => new PhaseLevelDto(x.phase, x.mi, x.lo, x.hi, x.md, x.me, x.n)).ToList();
            if (lv.Count == 0) continue;
            var mv = moves[id].OrderBy(x => x.f).ThenBy(x => x.t)
                .Select(x => PhaseMoveDto.Of(x.f, x.t, x.md, x.lo, x.hi, x.me, x.loEx, x.hiEx, x.n, x.agree, x.excluded, id == divineId)).ToList();
            var path = new ItemPath(it.path);
            rows.Add(new LifecycleRowDto(id, it.name ?? Anchors.NameOf(path) ?? path.Humanized, it.category,
                lv.Max(x => x.N), vol.GetValueOrDefault(id), id == divineId,
                lv.MaxBy(x => x.MedianIdx)?.Phase, lv.MinBy(x => x.MedianIdx)?.Phase, lv, mv));
        }

        return new LifecycleDto(hardcore, PhaseDtos(), used, current?.Name, ageDays,
            ageDays is null ? null : Core.Analytics.Lifecycle.PhaseOf(ageDays.Value).Index,
            rows.OrderByDescending(r => r.TypicalVolDivPerDay).ToList());
    }

    // ---- Long term (permanent leagues) ----

    /// <summary>The permanent league with the longest measured history: a second one opened with 1.0 and has none yet.</summary>
    private async Task<LeagueDto?> PermanentLeagueAsync(IReadOnlyList<LeagueDto> leagues, bool hardcore, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        var days = (await c.QueryAsync<(int league, int days)>(new CommandDefinition(
            "SELECT league_id, max(days_traded) FROM longterm_item WHERE segment = 'all' GROUP BY league_id", cancellationToken: ct))).ToDictionary(x => x.league, x => x.days);
        return leagues.Where(l => l.Kind == "standard" && l.Hardcore == hardcore)
            .OrderByDescending(l => days.GetValueOrDefault(l.Id)).ThenByDescending(l => l.LastHour).FirstOrDefault();
    }

    public async Task<LongTermDto> LongTermAsync(bool hardcore, string segment, CancellationToken ct)
    {
        var leagues = await LeaguesAsync(ct);
        var perm = await PermanentLeagueAsync(leagues, hardcore, ct);
        var markers = leagues.Where(l => l.Kind is "challenge" or "event" && l.Hardcore == hardcore && perm is not null && l.Start > perm.Start).ToList();
        var newest = leagues.Count == 0 ? 0 : leagues.Max(l => l.LastHour ?? 0);
        var starts = markers.Select(l => new LeagueMarkerDto(l.Name, l.Start!.Value)).OrderBy(m => m.T).ToList();
        var ends = markers.Where(l => l.LastHour < newest - 3 * 86400).Select(l => new LeagueMarkerDto(l.Name, l.LastHour!.Value)).OrderBy(m => m.T).ToList();
        if (perm is null) return new LongTermDto(null, segment, ["permanent", "all"], Core.Analytics.LongTerm.Horizons, starts, ends, []);

        await using var c = await db.OpenAsync(ct);
        var p = new { leagueId = perm.Id, segment, unit = Unit.Current };
        string[] segments = ["permanent", "all"];
        var divineId = await c.ExecuteScalarAsync<int?>(new CommandDefinition("SELECT id FROM item WHERE path = @p", new { p = Unit.Yardstick(Anchors.Divine, Anchors.Exalted, Anchors.Chaos).Value }, cancellationToken: ct));

        var holds = (await c.QueryAsync<(int item, int h, int w, double n, double med, double p10, double p90, double hit, double? medEx, double? hitEx, double? medChaos)>(new CommandDefinition("""
            SELECT item_id, horizon_d, windows, n_eff, med_div, p10_div, p90_div, hit_div, med_ex, hit_ex, med_chaos
            FROM longterm_hold WHERE unit = @unit AND league_id = @leagueId AND segment = @segment ORDER BY horizon_d
            """, p, cancellationToken: ct))).ToLookup(x => x.item, x => new HoldDto(x.h, x.w, x.n, x.med, x.p10, x.p90, x.hit, x.medEx, x.hitEx, x.medChaos));
        var events = (await c.QueryAsync<(int item, string kind, int n, double med, double lo, double hi, double agree)>(new CommandDefinition("""
            SELECT item_id, kind, events, med_div, lo_div, hi_div, agree FROM longterm_event WHERE unit = @unit AND league_id = @leagueId AND segment = @segment
            """, p, cancellationToken: ct))).ToLookup(x => x.item, x => new EventEffectDto(x.kind, x.n, x.med, x.lo, x.hi, x.agree));
        var rows = await c.QueryAsync<(int item, string path, string? name, string category, DateTime first, DateTime last, int days,
            double? cagrDiv, double? cagrEx, double? vol, double? dd, double? volDiv, double? lastDiv, double? lastEx)>(new CommandDefinition("""
            SELECT t.item_id, i.path, i.name, i.category, t.first_day, t.last_day, t.days_traded,
                   t.cagr_div, t.cagr_ex, t.ann_vol, t.max_drawdown, t.med_vol_div_day, t.last_div, t.last_ex
            FROM longterm_item t JOIN item i ON i.id = t.item_id
            WHERE t.unit = @unit AND t.league_id = @leagueId AND t.segment = @segment ORDER BY t.med_vol_div_day DESC NULLS LAST
            """, p, cancellationToken: ct));

        var items = rows.Select(r =>
        {
            var path = new ItemPath(r.path);
            return new LongTermRowDto(r.item, r.name ?? Anchors.NameOf(path) ?? path.Humanized, r.category, r.item == divineId,
                Unix(r.first), Unix(r.last), r.days, r.cagrDiv, r.cagrEx, r.vol, r.dd, r.volDiv, r.lastDiv, r.lastEx,
                holds[r.item].ToList(), events[r.item].ToList());
        }).ToList();
        return new LongTermDto(perm, segment, segments, Core.Analytics.LongTerm.Horizons, starts, ends, items);
    }

    // ---- Simplified advice ----

    /// <param name="mode">"now": the league as it is; "launch": as if it were day 0 (what to do at a new league's start).</param>
    public async Task<AdviceDto?> AdviceAsync(int leagueId, string mode, double minVolDiv, int top, CancellationToken ct) =>
        await DivinesOnly(() => AdviceCoreAsync(leagueId, mode, minVolDiv, top, null, ct)) is { } a ? a.Dto : null;

    /// <summary>The advice endpoint and its log are measured in Divines only, whatever the view's unit.</summary>
    private static async Task<T> DivinesOnly<T>(Func<Task<T>> run)
    {
        using var _ = Unit.Use(Unit.Div);
        return await run();
    }

    /// <summary>
    /// Simplified advice. The look-ahead is the player's horizon (next milestone, stop day, or the league's announced
    /// end, whichever comes first); without a profile, the next lifecycle phase. Moves are measured from the current
    /// phase to the phase containing the horizon; a horizon inside the current phase has no measured move.
    /// </summary>
    public async Task<(AdviceDto Dto, List<AdvicePick> Buy, List<AdvicePick> Sell, List<AdvicePick> Currency, Dictionary<int, ItemRowDto> Live)?> AdviceCoreAsync(
        int leagueId, string mode, double minVolDiv, int top, PlayerProfile? profile, CancellationToken ct, double? ageOverride = null)
    {
        var league = await LeagueAsync(leagueId, ct);
        var asOf = await AsOfAsync(leagueId, ct);
        if (league is null) return null;
        var launch = mode == "launch";
        var ageDays = ageOverride ?? (launch || asOf is null || league.Start is null ? 0 : Math.Max(0, (asOf.Value - league.Start.Value) / 86400.0));
        var phases = Core.Analytics.Lifecycle.Phases;
        var phase = Core.Analytics.Lifecycle.PhaseOf(ageDays);
        // In launch mode the league's own end date does not apply: it describes a league that has not started.
        double? endDay = !launch && league.End is { } end && league.Start is { } st ? (end - st) / 86400.0 : null;
        var horizon = profile is null && endDay is null ? null : Horizons.Next(profile ?? PlayerProfile.Default with { Milestones = [], StopDay = null }, ageDays, endDay);
        var targetIdx = Horizons.TargetPhase(ageDays, horizon);
        var next = targetIdx is { } ti ? phases[ti] : null;
        var horizonInsidePhase = horizon is not null && next is null;

        await using var c = await db.OpenAsync(ct);
        var ids = (await c.QueryAsync<(int id, string path, string? name, string category)>(new CommandDefinition(
            "SELECT id, path, name, category FROM item", cancellationToken: ct))).ToDictionary(x => x.id);
        int? IdOf(ItemPath p) => ids.Values.Where(x => x.path == p.Value).Select(x => (int?)x.id).FirstOrDefault();
        int? exId = IdOf(Anchors.Exalted), chaosId = IdOf(Anchors.Chaos), divId = IdOf(Anchors.Divine);

        var seasonal = new Dictionary<int, SeasonalPrior>();
        var holds = new Dictionary<int, HoldPrior>();
        var typicalVol = new Dictionary<int, double>();
        string basis;
        IReadOnlyList<string> basisLeagues;
        if (horizonInsidePhase)
        {
            basisLeagues = [];
            basis = Loc.T($"Your horizon ({horizon!.Label}) falls inside the current phase ({phase.Label}): past leagues give no measured move that short. Hold.",
                $"Ваш горизонт ({horizon!.Label}) внутри текущей фазы ({phase.Label}): для такого короткого срока прошлые лиги не дают измеренного движения. Держите.");
        }
        else if (next is not null)
        {
            var moves = await c.QueryAsync<(int item, double md, double lo, double hi, short n, float agree, short excluded)>(new CommandDefinition("""
                SELECT item_id, median_div, lo_div, hi_div, n, agree, excluded FROM lifecycle_move
                WHERE hardcore = @hc AND from_phase = @f AND to_phase = @t
                """, new { hc = league.Hardcore, f = (short)phase.Index, t = (short)next.Index }, cancellationToken: ct));
            foreach (var m in moves) seasonal[m.item] = new SeasonalPrior(phase.Label, next.Label, m.md, m.lo, m.hi, m.n, m.agree, m.excluded);
            foreach (var v in await c.QueryAsync<(int item, double perDay)>(new CommandDefinition("""
                SELECT v.item_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY v.vol_div / greatest(1, v.hours_traded / 24.0))
                FROM lifecycle_value v JOIN league l ON l.id = v.league_id
                WHERE l.hardcore = @hc AND v.phase = @f AND v.suspect IS NULL GROUP BY v.item_id
                """, new { hc = league.Hardcore, f = (short)phase.Index }, cancellationToken: ct)))
                typicalVol[v.item] = v.perDay;
            basisLeagues = (await c.QueryAsync<string>(new CommandDefinition("""
                SELECT l.name FROM league l WHERE l.hardcore = @hc AND EXISTS (SELECT 1 FROM lifecycle_value v WHERE v.league_id = l.id)
                ORDER BY l.first_hour
                """, new { hc = league.Hardcore }, cancellationToken: ct))).ToList();
            basis = horizon is null
                ? Loc.T($"Past leagues, {phase.Label} → {next.Label}", $"Прошлые лиги, {phase.Label} → {next.Label}")
                : Loc.T($"Past leagues, {phase.Label} → {next.Label} (the phase of your horizon: {horizon.Label})",
                    $"Прошлые лиги, {phase.Label} → {next.Label} (фаза вашего горизонта: {horizon.Label})");
        }
        else
        {
            var leagues = await LeaguesAsync(ct);
            var perm = await PermanentLeagueAsync(leagues, league.Hardcore, ct);
            const int horizonDays = 90;
            if (perm is not null)
                foreach (var h in await c.QueryAsync<(int item, double med, double p10, double p90, double hit, double nEff)>(new CommandDefinition("""
                    SELECT item_id, med_div, p10_div, p90_div, hit_div, n_eff FROM longterm_hold
                    WHERE unit = 'div' AND league_id = @id AND segment = 'permanent' AND horizon_d = @horizonDays
                    """, new { id = perm.Id, horizonDays }, cancellationToken: ct)))
                    holds[h.item] = new HoldPrior(horizonDays, h.med, h.p10, h.p90, h.hit, h.nEff);
            basisLeagues = perm is null ? [] : [perm.Name];
            basis = Loc.T($"Permanent league, {horizonDays}-day holds (the league is past day {phase.FromDay})",
                $"Постоянная лига, удержание {horizonDays} дней (лига уже после дня {phase.FromDay})");
        }

        var live = launch ? new Dictionary<int, ItemRowDto>() : (await ItemsAsync(leagueId, 24, ct)).ToDictionary(r => r.ItemId);
        // Patch caveats: items whose history no longer applies get no lifecycle-based pick; others carry the caveat.
        var caveats = (await caveatRepo.ActiveAsync(ct)).Where(cv => cv.ItemId is not null).ToLookup(cv => cv.ItemId!.Value);
        var candidates = seasonal.Keys.Concat(holds.Keys).Distinct()
            .Where(id => id != divId && ids.ContainsKey(id) && !caveats[id].Any(cv => Caveats.DropsHistory(cv.Effect)));
        var inputs = candidates.Select(id =>
        {
            var it = ids[id];
            var path = new ItemPath(it.path);
            live.TryGetValue(id, out var r);
            // Live liquidity = units traded × robust price: summing traded value lets mispriced fills inflate it.
            var vol = launch ? typicalVol.GetValueOrDefault(id) : r is null ? 0 : r.Vol24hItem * r.PriceDiv;
            return new AdviceInput(id, it.name ?? Anchors.NameOf(path) ?? path.Humanized, id == exId, id == chaosId,
                r?.PriceDiv, r?.Chg7d, r?.ZValue, r?.Rsi14, vol, launch ? 24 : r?.HoursTraded24h ?? 0,
                seasonal.GetValueOrDefault(id), holds.GetValueOrDefault(id));
        }).ToList();

        var byId = inputs.ToDictionary(x => x.ItemId);
        var (buy, sell, currency) = Core.Analytics.Advice.Rank(inputs, minVolDiv, top, liveMarket: !launch);
        AdvicePick WithCaveats(AdvicePick p) => caveats[p.ItemId].Any()
            ? p with { Factors = [.. p.Factors, .. caveats[p.ItemId].Select(cv => new AdviceFactor(Loc.T("patch", "патч"), 0, Caveats.Text(cv)))] }
            : p;
        buy = buy.Select(WithCaveats).ToList();
        sell = sell.Select(WithCaveats).ToList();
        currency = currency.Select(WithCaveats).ToList();
        AdvicePickDto Dto(AdvicePick p)
        {
            live.TryGetValue(p.ItemId, out var r);
            return new AdvicePickDto(p.ItemId, p.Name, ids[p.ItemId].category, p.Score, p.Headline, p.ExpectedMedian, p.Horizon,
                r?.PriceDiv, r?.PriceEx, byId[p.ItemId].VolDivPerDay,
                p.Factors.Select(f => new AdviceFactorDto(f.Name, f.Contribution, f.Text)).ToList());
        }
        var dto = new AdviceDto(league, launch ? "launch" : "now", ageDays, horizon?.Label, basis, basisLeagues, minVolDiv,
            currency.Select(Dto).ToList(), buy.Select(Dto).ToList(), sell.Select(Dto).ToList(),
            next is null ? null : await AccuracyAsync("currency", phase.Index, next.Index, ct));
        return (dto, buy, sell, currency, live);
    }
}
