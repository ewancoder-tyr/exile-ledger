using System.Text.Json;
using Dapper;
using Ledger.Core.Analytics;
using Ledger.Data;
using Microsoft.Extensions.Logging;
using ZstdSharp;

namespace Ledger.Ingest.Scout;

/// <summary>
/// Unique-item prices by day from poe2scout (https://api.poe2scout.com, MIT, public, no key), for past leagues and the
/// live ones. Supplementary only: poe2scout logs the cheapest asking price on the trade site about twice a day, so
/// these are listings, not sales. We never call the trade site ourselves. Responses are kept raw (zstd); one request
/// every 2 seconds.
/// <para>Gap-free by design: each item's last fetch is stored (scout_item_sync), so every run asks only for the days
/// since then (a few days after a short outage, weeks after a long one), new items get their whole history, and a
/// league that has ended is fetched once more afterwards so its last days are not lost. After that it is never
/// fetched again.</para>
/// </summary>
public sealed class ScoutSync(IHttpClientFactory factory, Db db, RawStore raw, TimeProvider time, ILogger<ScoutSync> log)
{
    public const string HttpClientName = "poe2scout";
    public static readonly Uri DefaultBase = new("https://api.poe2scout.com/");
    private static readonly TimeSpan Pause = TimeSpan.FromSeconds(2);
    /// <summary>A live league's item is refetched once it is this old (poe2scout adds about one day a day).</summary>
    public static readonly TimeSpan LiveRefresh = TimeSpan.FromHours(20);
    /// <summary>An ended league is fetched once more when its last fetch is earlier than this after its end.</summary>
    public static readonly TimeSpan AfterEnd = TimeSpan.FromDays(2);
    /// <summary>A day counts only with at least this many listings behind its price.</summary>
    public const int MinListings = 3;
    /// <summary>Overlap with the stored days, so late corrections on poe2scout's side are picked up.</summary>
    public const int OverlapDays = 3;
    public const int MaxDays = 400;

    private sealed record ScoutLeague(string Value, bool IsCurrent);
    private sealed record ScoutItem(int ItemId, string CategoryApiId, string? Name, string? Type, double? CurrentPrice, string? IconUrl);
    private sealed record DailyStat(string Time, double Open, double High, double Low, double Close, double Average, int Volume);
    private sealed record Daily(List<DailyStat>? DailyStats, bool HasMore);

    private static readonly JsonSerializerOptions Json = new() { PropertyNameCaseInsensitive = true };

    /// <summary>Whether an item's history is due, and how many days to ask for (null: not due).</summary>
    /// <param name="lastFetch">When it was last fetched; null when never.</param>
    /// <param name="lastDay">The newest day stored for it.</param>
    /// <param name="live">The league is still running (poe2scout's own flag).</param>
    /// <param name="end">When the league ended (only used when not live).</param>
    public static int? DaysDue(DateTime now, DateTime? lastFetch, DateTime? lastDay, bool live, DateTime? end)
    {
        if (lastFetch is null) return MaxDays;
        var due = live ? now - lastFetch.Value >= LiveRefresh : end is { } e && lastFetch.Value < e + AfterEnd && now >= e + AfterEnd;
        if (!due) return null;
        if (lastDay is null) return MaxDays;
        return Math.Clamp((int)Math.Ceiling((now.Date - lastDay.Value.Date).TotalDays) + OverlapDays, OverlapDays, MaxDays);
    }

    /// <param name="maxRequests">Stop after this many history requests (the rest is picked up next run).</param>
    /// <returns>Requests made and day rows loaded.</returns>
    public async Task<(int requests, int days)> SyncAsync(int maxRequests = int.MaxValue, Action<string>? progress = null, CancellationToken ct = default)
    {
        var http = factory.CreateClient(HttpClientName);
        var leagues = JsonSerializer.Deserialize<List<ScoutLeague>>(await http.GetStringAsync("poe2/Leagues", ct), Json) ?? [];
        await Task.Delay(Pause, time, ct);
        List<(int id, string name, DateTime? end)> ours;
        await using (var c = await db.OpenAsync(ct))
            ours = (await c.QueryAsync<(int, string, DateTime?)>(new CommandDefinition("""
                SELECT id, name, least(coalesce(end_utc, last_hour), last_hour) FROM league
                WHERE coalesce(start_utc, first_hour) IS NOT NULL AND name NOT IN ('Standard', 'Hardcore')
                """, cancellationToken: ct))).ToList();
        var now = time.GetUtcNow().UtcDateTime;
        var requests = 0;
        var days = 0;
        // Softcore challenge leagues we also have CX data for (Div:Ex conversion and league start).
        foreach (var sl in leagues)
        {
            var league = ours.FirstOrDefault(o => string.Equals(o.name, sl.Value, StringComparison.OrdinalIgnoreCase));
            if (league.name is null || league.name.StartsWith("HC ", StringComparison.OrdinalIgnoreCase)) continue;
            var state = await ItemStateAsync(league.id, sl.Value, ct);
            // An ended league whose every item was fetched well after its end is done: no requests at all.
            if (!sl.IsCurrent && state.Count > 0 && state.Values.All(s => DaysDue(now, s.fetched, s.lastDay, false, league.end) is null))
                continue;
            var items = JsonSerializer.Deserialize<List<ScoutItem>>(await http.GetStringAsync($"poe2/Leagues/{Uri.EscapeDataString(sl.Value)}/Items", ct), Json) ?? [];
            await Task.Delay(Pause, time, ct);
            var uniques = items.Where(i => !string.IsNullOrEmpty(i.Name) && i.CurrentPrice > 0).ToList();
            await UpsertUniquesAsync(uniques, ct);
            var due = uniques.Select(u =>
            {
                var st = state.GetValueOrDefault(u.ItemId);
                return (u, count: DaysDue(now, st.fetched, st.lastDay, sl.IsCurrent, league.end));
            }).Where(x => x.count is not null).ToList();
            progress?.Invoke($"{sl.Value}: {uniques.Count} uniques{(sl.IsCurrent ? " (live)" : " (ended)")}, {due.Count} due");
            foreach (var (u, count) in due)
            {
                if (requests >= maxRequests) break;
                var body = await http.GetByteArrayAsync(
                    $"poe2/Leagues/{Uri.EscapeDataString(sl.Value)}/Items/{u.ItemId}/DailyStatsHistory?dayCount={count}", ct);
                requests++;
                var fetchedAt = time.GetUtcNow().UtcDateTime;
                // Raw responses are kept: the first full history as <id>.json.zst, later partial ones beside it by time.
                var rel = Path.Combine("scout", Slug(sl.Value), count >= MaxDays ? $"{u.ItemId}.json.zst" : Path.Combine($"{u.ItemId}", $"{fetchedAt:yyyyMMddHHmm}.json.zst"));
                var full = raw.FullPath(rel);
                Directory.CreateDirectory(Path.GetDirectoryName(full)!);
                await File.WriteAllBytesAsync(full + ".tmp", new Compressor(12).Wrap(body).ToArray(), ct);
                File.Move(full + ".tmp", full, overwrite: true);
                days += await LoadDaysAsync(league.id, u.ItemId, body, ct);
                await MarkFetchedAsync(league.id, u.ItemId, fetchedAt, count!.Value, ct);
                await Task.Delay(Pause, time, ct);
                if (requests % 100 == 0) progress?.Invoke($"  {requests} requests");
            }
        }
        log.LogInformation("source={Source}: {Requests} requests, {Days} day rows", "poe2scout", requests, days);
        return (requests, days);
    }

    /// <summary>Per item of a league: last fetch and newest stored day. Items fetched before scout_item_sync existed
    /// count their raw file's time as the last fetch.</summary>
    private async Task<Dictionary<int, (DateTime? fetched, DateTime? lastDay)>> ItemStateAsync(int leagueId, string leagueName, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        var rows = await c.QueryAsync<(int id, DateTime? fetched, DateTime? lastDay)>(new CommandDefinition("""
            SELECT coalesce(d.scout_id, s.scout_id), s.fetched_at, d.last_day
            FROM (SELECT scout_id, max(day) AS last_day FROM scout_unique_day WHERE league_id = @leagueId GROUP BY 1) d
            FULL JOIN (SELECT scout_id, fetched_at FROM scout_item_sync WHERE league_id = @leagueId) s ON s.scout_id = d.scout_id
            """, new { leagueId }, cancellationToken: ct));
        var dir = raw.FullPath(Path.Combine("scout", Slug(leagueName)));
        return rows.ToDictionary(r => r.id, r =>
        {
            var legacy = Path.Combine(dir, $"{r.id}.json.zst");
            DateTime? fetched = r.fetched ?? (File.Exists(legacy) ? File.GetLastWriteTimeUtc(legacy) : null);
            return (fetched, r.lastDay);
        });
    }

    private async Task MarkFetchedAsync(int leagueId, int scoutId, DateTime fetchedAt, int dayCount, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("""
            INSERT INTO scout_item_sync (league_id, scout_id, fetched_at, day_count) VALUES (@leagueId, @scoutId, @fetchedAt, @dayCount)
            ON CONFLICT (league_id, scout_id) DO UPDATE SET fetched_at = excluded.fetched_at, day_count = excluded.day_count
            """, new { leagueId, scoutId, fetchedAt, dayCount }, cancellationToken: ct));
    }

    private async Task UpsertUniquesAsync(List<ScoutItem> uniques, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("""
            INSERT INTO scout_unique (scout_id, name, base_type, category, icon) VALUES (@ItemId, @Name, @Type, @CategoryApiId, @IconUrl)
            ON CONFLICT (scout_id) DO UPDATE SET name = excluded.name, base_type = excluded.base_type, category = excluded.category,
                icon = excluded.icon, loaded_at = now()
            """, uniques.Select(u => new { u.ItemId, u.Name, Type = u.Type ?? "", u.CategoryApiId, u.IconUrl }), cancellationToken: ct));
    }

    private static async Task<int> LoadDaysAsync(Db db, int leagueId, int scoutId, byte[] body, CancellationToken ct)
    {
        var stats = JsonSerializer.Deserialize<Daily>(body, Json)?.DailyStats ?? [];
        var rows = stats.Where(s => s.Average > 0 && DateOnly.TryParse(s.Time, out _))
            .Select(s => new { leagueId, scoutId, day = DateOnly.Parse(s.Time).ToDateTime(TimeOnly.MinValue), avg = s.Average, low = s.Low, listings = s.Volume })
            .ToList();
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("""
            INSERT INTO scout_unique_day (league_id, scout_id, day, avg_ex, low_ex, listings) VALUES (@leagueId, @scoutId, @day, @avg, @low, @listings)
            ON CONFLICT (league_id, scout_id, day) DO UPDATE SET avg_ex = excluded.avg_ex, low_ex = excluded.low_ex, listings = excluded.listings
            """, rows, cancellationToken: ct));
        return rows.Count;
    }

    private Task<int> LoadDaysAsync(int leagueId, int scoutId, byte[] body, CancellationToken ct) => LoadDaysAsync(db, leagueId, scoutId, body, ct);

    /// <summary>Converts day prices to Divines with our own daily Div:Ex, then rebuilds unique_lifecycle_move.</summary>
    public async Task<int> DeriveAsync(CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("""
            UPDATE scout_unique_day d SET avg_div = d.avg_ex / x.div_ex
            FROM (SELECT league_id, date_trunc('day', hour)::date AS day, percentile_cont(0.5) WITHIN GROUP (ORDER BY value) AS div_ex
                  FROM index_hour WHERE name = 'div_ex' AND value > 0 GROUP BY 1, 2) x
            WHERE x.league_id = d.league_id AND x.day = d.day
            """, cancellationToken: ct, commandTimeout: 300));
        await c.ExecuteAsync(new CommandDefinition("""
            UPDATE scout_unique_day d SET avg_chaos = d.avg_div * x.chaos_div
            FROM (SELECT league_id, date_trunc('day', hour)::date AS day, percentile_cont(0.5) WITHIN GROUP (ORDER BY value) AS chaos_div
                  FROM index_hour WHERE name = 'chaos_div' AND value > 0 GROUP BY 1, 2) x
            WHERE x.league_id = d.league_id AND x.day = d.day AND d.avg_div IS NOT NULL
            """, cancellationToken: ct, commandTimeout: 300));
        var moves = new List<(bool hc, int item, PhaseMove m)>();
        foreach (var hc in new[] { false, true })
        {
            var byLeague = await PhaseValuesAsync(hc, ct);
            foreach (var item in byLeague.SelectMany(l => l.Items.Keys).Distinct())
            {
                var leagues = byLeague.Where(l => l.Items.ContainsKey(item)).Select(l => l.Items[item]).ToList();
                foreach (var m in Lifecycle.Moves(leagues)) moves.Add((hc, item, m));
            }
        }
        await using var tx = await c.BeginTransactionAsync(ct);
        await c.ExecuteAsync("TRUNCATE unique_lifecycle_move", transaction: tx);
        await c.ExecuteAsync("""
            INSERT INTO unique_lifecycle_move (hardcore, scout_id, from_phase, to_phase, median_div, lo_div, hi_div, median_ex, n, agree, excluded, lo_ex, hi_ex, agree_ex,
                median_chaos, lo_chaos, hi_chaos, agree_chaos)
            VALUES (@hc, @item, @from, @to, @md, @lo, @hi, @me, @n, @agree, @excluded, @loEx, @hiEx, @agreeEx, @mc, @loC, @hiC, @agreeC)
            """, moves.Select(x => new
            {
                x.hc, x.item, from = (short)x.m.FromPhase, to = (short)x.m.ToPhase, md = x.m.MedianDiv, lo = x.m.LoDiv, hi = x.m.HiDiv,
                me = x.m.MedianEx, n = (short)x.m.N, agree = (float)x.m.Agree, excluded = (short)x.m.Excluded,
                loEx = x.m.LoEx, hiEx = x.m.HiEx, agreeEx = (float)x.m.AgreeEx,
                mc = x.m.MedianChaos, loC = x.m.LoChaos, hiC = x.m.HiChaos, agreeC = (float)x.m.AgreeChaos,
            }), tx);
        await tx.CommitAsync(ct);
        log.LogInformation("source={Source}: {Moves} unique lifecycle moves", "poe2scout", moves.Count);
        return moves.Count;
    }

    /// <summary>Per league (in start order), each unique's phase values from its daily asking prices (Div). A phase
    /// needs two days with at least <see cref="MinListings"/> listings; "hours traded" is days × 24.</summary>
    public async Task<List<(int Id, IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>> Items)>> PhaseValuesAsync(bool hardcore, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        var rows = (await c.QueryAsync<(int league, DateTime start, int item, DateTime day, double? div, double ex, int listings, double? chaos)>(new CommandDefinition("""
            SELECT d.league_id, coalesce(l.start_utc, l.first_hour), d.scout_id, d.day, d.avg_div, d.avg_ex, d.listings, d.avg_chaos
            FROM scout_unique_day d JOIN league l ON l.id = d.league_id
            WHERE d.listings >= @MinListings AND l.hardcore = @hardcore
            """, new { MinListings, hardcore }, cancellationToken: ct, commandTimeout: 300))).ToList();
        var result = new List<(int, DateTime, IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>>)>();
        foreach (var byLeague in rows.GroupBy(r => r.league))
        {
            var items = new Dictionary<int, IReadOnlyList<PhaseValue>>();
            foreach (var byItem in byLeague.GroupBy(r => r.item))
            {
                var values = new List<PhaseValue>();
                foreach (var p in Lifecycle.Phases)
                {
                    var inPhase = byItem.Where(r => r.div is > 0 && p.Contains((r.day - r.start).TotalDays + 0.5)).ToList();
                    if (inPhase.Count < 2) continue;
                    values.Add(new PhaseValue(p.Index, Median(inPhase.Select(r => r.div!.Value)), Median(inPhase.Select(r => r.ex)),
                        Median(inPhase.Select(r => (double)r.listings)), inPhase.Count * 24,
                        PriceChaos: inPhase.All(r => r.chaos is > 0) ? Median(inPhase.Select(r => r.chaos!.Value)) : 0));
                }
                if (values.Count >= 2) items[byItem.Key] = Lifecycle.FlagSuspects(values);
            }
            result.Add((byLeague.Key, byLeague.First().start, items));
        }
        return result.OrderBy(r => r.Item2).Select(r => (r.Item1, r.Item3)).ToList();
    }

    private static string Slug(string s) => string.Concat(s.ToLowerInvariant().Select(ch => char.IsLetterOrDigit(ch) ? ch : '-'));

    private static double Median(IEnumerable<double> values)
    {
        var xs = values.OrderBy(v => v).ToList();
        return xs.Count % 2 == 1 ? xs[xs.Count / 2] : (xs[xs.Count / 2 - 1] + xs[xs.Count / 2]) / 2;
    }
}
