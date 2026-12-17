using System.Diagnostics;
using System.Text.Json;
using Ledger.Core;
using Ledger.Core.Analytics;
using Ledger.Data;
using Microsoft.Extensions.Logging;

namespace Ledger.Ingest;

/// <summary>
/// Rebuilds the derived tables from <c>market_hour</c>: incrementally from the last derived hour
/// (re-deriving from the start of that UTC day so candles stay whole), or in full.
/// Private leagues are skipped: they are excluded from analytics.
/// </summary>
public sealed class Deriver(MarketRepository markets, DerivedRepository derived, Db db, ILogger<Deriver> log)
{
    private const long Day = 86400;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    public static readonly string[] CurveSeries = ["div_ex", "chaos_div"];

    public async Task DeriveAllAsync(bool full, CancellationToken ct = default)
    {
        var anchors = await derived.AnchorIdsAsync(ct);
        if (anchors is null)
        {
            log.LogWarning("source={Source}: anchors not seen yet; nothing to derive", "derive");
            return;
        }
        var changed = false;
        foreach (var league in await markets.LeaguesAsync(ct))
        {
            if (league.Private || league.LastHour is null) continue;
            changed |= await DeriveLeagueAsync(league, anchors, full, ct);
            if (await derived.MissingExSignalsAsync(league.Id, ct)) await FillExSignalsAsync(league, anchors, ct);
        }
        if (changed || full || await derived.MissingChaosLifecycleAsync(ct))
        {
            await RebuildCurvesAsync(ct);
            await RebuildLifecycleAsync(anchors, ct);
            await RebuildLongTermAsync(ct);
        }
        else if (await derived.MissingExLongTermAsync(ct)) await RebuildLongTermAsync(ct);
    }

    public async Task<bool> DeriveLeagueAsync(LeagueRow league, AnchorIds anchors, bool full, CancellationToken ct)
    {
        var derivedTo = full ? null : await derived.DerivedToAsync(league.Id, ct);
        if (derivedTo is not null && derivedTo >= league.LastHour) return false;

        var start = derivedTo?.AddHours(1) ?? league.FirstSeen;
        var fromUnix = new DateTimeOffset(start).ToUnixTimeSeconds();
        fromUnix -= fromUnix % Day;
        var from = DateTimeOffset.FromUnixTimeSeconds(fromUnix).UtcDateTime;
        var sw = Stopwatch.StartNew();

        await derived.DeleteFromAsync(league.Id, from, from, ct);

        // 1. Prices and per-hour indices.
        var rates = await derived.RatesBeforeAsync(league.Id, from, ct);
        var index = new List<(DateTime, string, double)>();
        long priceRows = 0;
        DateTime? last = null;
        await using (var pw = await DerivedRepository.PriceWriter.OpenAsync(db, league.Id, ct))
        {
            await foreach (var (hour, obs) in derived.MarketHoursAsync(league.Id, from, ct))
            {
                var p = Pricer.PriceHour(obs, anchors, rates);
                rates = p.Rates;
                last = hour;
                foreach (var x in p.Prices) { await pw.WriteAsync(hour, x, ct); priceRows++; }
                if (rates.DivEx is double d) index.Add((hour, "div_ex", d));
                if (rates.ChaosEx is double c) index.Add((hour, "chaos_ex", c));
                if (rates.ChaosDiv is double cd) index.Add((hour, "chaos_div", cd));
                index.Add((hour, "volume_ex", p.Activity.VolumeEx));
                if (rates.DivEx is > 0) index.Add((hour, "volume_div", p.Activity.VolumeEx / rates.DivEx.Value));
                if (rates.ChaosEx is > 0) index.Add((hour, "volume_chaos", p.Activity.VolumeEx / rates.ChaosEx.Value));
                index.Add((hour, "markets_listed", p.Activity.MarketsListed));
                index.Add((hour, "markets_active", p.Activity.MarketsActive));
                index.Add((hour, "items_traded", p.Activity.ItemsTraded));
            }
            await pw.CompleteAsync(ct);
        }
        await derived.WriteIndexAsync(league.Id, index, ct);

        // 2. Per-item stats, candles and the latest snapshot.
        var lookback = from.AddDays(-8);
        var stats = new List<(int, ItemStat)>();
        var candles = new List<(int, string, Candle)>();
        var latest = new List<(int, DateTime, string, double[], string?, string?)>();
        long statRows = 0;
        await foreach (var (item, rows) in derived.PricesByItemAsync(league.Id, lookback, ct))
        {
            var series = rows.Select(r => new SeriesObs(Unix(r.Hour), r.PriceDiv, r.PriceEx, r.VolItem, r.VolEx, r.StockItem, r.Confidence)).ToList();
            var useEx = item == anchors.Divine;
            var s = Indicators.Compute(series, fromUnix, useEx);
            foreach (var x in s) stats.Add((item, x));
            statRows += s.Count;

            var recent = rows.Where(r => r.Hour >= from)
                .Select(r => new PriceObs(Unix(r.Hour), r.PriceEx, r.PriceDiv, r.PriceChaos, r.VolItem, r.VolEx, r.StockItem)).ToList();
            foreach (var iv in new[] { "4h", "1d" })
                foreach (var k in Candles.Build(recent, iv)) candles.Add((item, iv, k));

            if (s.Count > 0)
            {
                var lastStat = s[^1];
                var spark = s.Where(x => x.Hour > lastStat.Hour - 7 * Day)
                    .GroupBy(x => x.Hour / (4 * 3600))
                    .Select(g => useEx ? g.Last().PriceEx : g.Last().PriceDiv)
                    .ToArray();
                latest.Add((item, DateTimeOffset.FromUnixTimeSeconds(lastStat.Hour).UtcDateTime, JsonSerializer.Serialize(lastStat, Json), spark,
                    ExSignals(item, series, anchors), ChaosSignals(item, rows, anchors)));
            }

            if (stats.Count > 200_000) { await derived.WriteStatsAsync(league.Id, stats, ct); stats.Clear(); }
            if (candles.Count > 200_000) { await derived.WriteCandlesAsync(league.Id, candles, ct); candles.Clear(); }
        }
        await derived.WriteStatsAsync(league.Id, stats, ct);
        await derived.WriteCandlesAsync(league.Id, candles, ct);
        await derived.UpsertLatestAsync(league.Id, latest, ct);

        if (last is not null) await derived.SetDerivedToAsync(league.Id, last.Value, ct);
        log.LogInformation("source={Source} league={League}: derived from {From:u} to {To:u}: {Prices} prices, {Stats} stats in {Elapsed:F1}s",
            "derive", league.Name, from, last, priceRows, statRows, sw.Elapsed.TotalSeconds);
        return true;
    }

    /// <summary>z and RSI of the item's last hour measured in Exalted. The Exalted Orb itself, constant there, keeps its Divine ones.</summary>
    private static string ExSignals(int item, IReadOnlyList<SeriesObs> series, AnchorIds anchors)
    {
        var s = Indicators.Compute(series, series[^1].Hour, useEx: item != anchors.Exalted)[^1];
        return JsonSerializer.Serialize(new { z = s.ZValue, rsi = s.Rsi14 }, Json);
    }

    /// <summary>z and RSI of the item's last hour measured in Chaos. The Chaos Orb itself, constant there, is measured in Exalted.</summary>
    private static string ChaosSignals(int item, IReadOnlyList<PriceRow> rows, AnchorIds anchors)
    {
        var self = item == anchors.Chaos;
        var series = rows.Select(r => new SeriesObs(Unix(r.Hour), self ? r.PriceEx : r.PriceChaos, r.PriceEx, r.VolItem, r.VolEx, r.StockItem, r.Confidence)).ToList();
        var s = Indicators.Compute(series, series[^1].Hour)[^1];
        return JsonSerializer.Serialize(new { z = s.ZValue, rsi = s.Rsi14 }, Json);
    }

    /// <summary>One-off per league: Exalted and Chaos signals for latest rows derived before they existed (also ended leagues).</summary>
    private async Task FillExSignalsAsync(LeagueRow league, AnchorIds anchors, CancellationToken ct)
    {
        var sw = Stopwatch.StartNew();
        var rows = new List<(int, string, string)>();
        await foreach (var (item, prices) in derived.PricesByItemAsync(league.Id, league.FirstSeen, ct))
        {
            var from = prices[^1].Hour.AddDays(-8);
            var recent = prices.Where(r => r.Hour >= from).ToList();
            rows.Add((item, ExSignals(item, recent
                .Select(r => new SeriesObs(Unix(r.Hour), r.PriceDiv, r.PriceEx, r.VolItem, r.VolEx, r.StockItem, r.Confidence)).ToList(), anchors),
                ChaosSignals(item, recent, anchors)));
        }
        await derived.SetExSignalsAsync(league.Id, rows, ct);
        log.LogInformation("source={Source} league={League}: Exalted signals for {Items} items in {Elapsed:F1}s", "derive", league.Name, rows.Count, sw.Elapsed.TotalSeconds);
    }

    /// <summary>
    /// Past-league envelopes per target league: softcore targets use softcore challenge/event leagues,
    /// hardcore targets use hardcore ones; only leagues that started before the target are used.
    /// </summary>
    public async Task RebuildCurvesAsync(CancellationToken ct = default)
    {
        var leagues = (await markets.LeaguesAsync(ct)).Where(l => !l.Private && l.Start is not null).ToList();
        var eligible = leagues.Where(l => l.Kind is "challenge" or "event").ToList();
        foreach (var series in CurveSeries)
        {
            var smoothed = new Dictionary<int, SortedDictionary<int, double>>();
            foreach (var l in eligible)
            {
                var start = l.Start!.Value;
                var pts = (await derived.IndexSeriesAsync(l.Id, series, ct))
                    .Where(p => p.hour >= start)
                    .Select(p => ((int)((p.hour - start).TotalHours), p.value)).ToList();
                smoothed[l.Id] = Envelope.Smooth(pts, 24);
            }
            foreach (var t in leagues)
            {
                var sources = eligible.Where(e => e.Id != t.Id && e.Hardcore == t.Hardcore && e.Start < t.Start)
                    .Select(e => smoothed[e.Id]).Where(x => x.Count > 0).ToList();
                await derived.ReplaceCurveAsync(t.Id, series, Envelope.Build(sources, 6), ct);
            }
        }
        log.LogInformation("source={Source}: envelopes rebuilt for {N} leagues from {E} eligible", "derive", leagues.Count, eligible.Count);
    }

    /// <summary>
    /// Item lifecycle by league age over challenge/event leagues (softcore and hardcore separately). A league that is
    /// still running contributes only the phases it has reached; leagues are past data relative to "now".
    /// </summary>
    public async Task RebuildLifecycleAsync(AnchorIds anchors, CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        var leagues = (await markets.LeaguesAsync(ct))
            .Where(l => !l.Private && l.Start is not null && l.Kind is "challenge" or "event").ToList();
        var values = new List<(int, int, PhaseValue)>();
        var perGroup = new Dictionary<(bool hc, int item), List<IReadOnlyList<PhaseValue>>>();

        foreach (var l in leagues)
        {
            var start = l.Start!.Value;
            await foreach (var (item, rows) in derived.PricesByItemAsync(l.Id, start, ct))
            {
                var series = rows.Select(r => ((r.Hour - start).TotalHours, r.PriceDiv, r.PriceEx, r.VolEx, r.PriceDiv > 0 ? r.PriceEx / r.PriceDiv : 0, r.PriceChaos)).ToList();
                var pv = Lifecycle.PhaseValues(series);
                if (pv.Count == 0) continue;
                foreach (var v in pv) values.Add((l.Id, item, v));
                if (!perGroup.TryGetValue((l.Hardcore, item), out var list)) perGroup[(l.Hardcore, item)] = list = [];
                list.Add(pv);
            }
        }

        var aggs = new List<(bool, int, PhaseAggregate)>();
        var moves = new List<(bool, int, PhaseMove)>();
        foreach (var ((hc, item), list) in perGroup)
        {
            foreach (var a in Lifecycle.Aggregate(list, useEx: item == anchors.Divine)) aggs.Add((hc, item, a));
            foreach (var m in Lifecycle.Moves(list)) moves.Add((hc, item, m));
        }
        await derived.ReplaceLifecycleAsync(values, aggs, moves, ct);
        log.LogInformation("source={Source}: lifecycle rebuilt from {Leagues} leagues: {Values} phase values, {Moves} moves in {Elapsed:F1}s",
            "derive", leagues.Count, values.Count, moves.Count, sw.Elapsed.TotalSeconds);
    }

    /// <summary>
    /// Long-horizon holding statistics for permanent leagues (kind 'standard'), over two segments: 'all' and
    /// 'permanent' (from the first challenge league start of the same hardcore flag). Challenge-league starts and
    /// ends (first/last hour with volume) are the events whose effect on the permanent league is measured.
    /// </summary>
    public async Task RebuildLongTermAsync(CancellationToken ct = default)
    {
        var leagues = (await markets.LeaguesAsync(ct)).Where(l => !l.Private && l.Start is not null).ToList();
        var newest = leagues.Count == 0 ? DateTime.MinValue : leagues.Max(l => l.LastHour ?? DateTime.MinValue);
        static long DayOf(DateTime d) { var u = new DateTimeOffset(DateTime.SpecifyKind(d, DateTimeKind.Utc)).ToUnixTimeSeconds(); return u - u % LongTerm.Day; }

        foreach (var perm in leagues.Where(l => l.Kind == "standard"))
        {
            var challenges = leagues.Where(l => l.Kind is "challenge" or "event" && l.Hardcore == perm.Hardcore && l.Start > perm.Start).ToList();
            var starts = challenges.Select(l => DayOf(l.Start!.Value)).ToList();
            // A league counts as ended only if its last hour is well before the newest data.
            var ends = challenges.Where(l => l.LastHour < newest.AddDays(-3)).Select(l => DayOf(l.LastHour!.Value)).ToList();

            var segments = new List<(string name, DateTime from)> { ("all", perm.Start!.Value) };
            if (challenges.Count > 0) segments.Add(("permanent", challenges.Min(l => l.Start!.Value)));

            foreach (var (segment, from) in segments)
            {
                var daily = await derived.DailyByItemAsync(perm.Id, from, ct);
                foreach (var unit in Unit.All)
                {
                    using var inUnit = Unit.Use(unit);
                    var items = new List<(int, ItemLongTerm)>();
                    var holds = new List<(int, HoldStats)>();
                    var events = new List<(int, EventEffect)>();
                    foreach (var (item, days) in daily)
                    {
                        var s = LongTerm.InUnit(days);
                        if (s.Count < 14) continue;
                        items.Add((item, LongTerm.Summary(s)));
                        foreach (var h in LongTerm.Horizons)
                            if (LongTerm.Hold(s, h) is { } hs) holds.Add((item, hs));
                        if (LongTerm.AroundEvents(s, "league_start", starts) is { } e1) events.Add((item, e1));
                        if (LongTerm.AroundEvents(s, "league_end", ends) is { } e2) events.Add((item, e2));
                    }
                    await derived.ReplaceLongTermAsync(perm.Id, segment, unit, items, holds, events, ct);
                    log.LogInformation("source={Source} league={League}: long-term {Segment} in {Unit}: {Items} items, {Starts} starts, {Ends} ends",
                        "derive", perm.Name, segment, unit, items.Count, starts.Count, ends.Count);
                }
            }
        }
    }

    private static long Unix(DateTime utc) => new DateTimeOffset(DateTime.SpecifyKind(utc, DateTimeKind.Utc)).ToUnixTimeSeconds();
}
