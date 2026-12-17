using Dapper;
using Ledger.Core.Analytics;
using Npgsql;
using NpgsqlTypes;

namespace Ledger.Data;

public sealed record PriceRow(int ItemId, DateTime Hour, double PriceEx, double PriceDiv, double PriceChaos, long VolItem, double VolEx, long StockItem, float Confidence);

/// <summary>Reads market_hour and writes the derived tables (price_hour, index_hour, candle, item_stat, item_latest, league_curve).</summary>
public sealed class DerivedRepository(Db db)
{
    public async Task<AnchorIds?> AnchorIdsAsync(CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        var rows = (await c.QueryAsync<(int id, string path)>(new CommandDefinition(
            "SELECT id, path FROM item WHERE path = ANY(@paths)",
            new { paths = new[] { Core.Anchors.Divine.Value, Core.Anchors.Exalted.Value, Core.Anchors.Chaos.Value } }, cancellationToken: ct))).ToDictionary(r => r.path, r => r.id);
        return rows.Count == 3
            ? new AnchorIds(rows[Core.Anchors.Divine.Value], rows[Core.Anchors.Exalted.Value], rows[Core.Anchors.Chaos.Value])
            : null;
    }

    public async Task<DateTime?> DerivedToAsync(int leagueId, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<DateTime?>(new CommandDefinition(
            "SELECT derived_to FROM derive_state WHERE league_id = @leagueId", new { leagueId }, cancellationToken: ct));
    }

    public async Task SetDerivedToAsync(int leagueId, DateTime to, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("""
            INSERT INTO derive_state (league_id, derived_to, derived_at) VALUES (@leagueId, @to, now())
            ON CONFLICT (league_id) DO UPDATE SET derived_to = excluded.derived_to, derived_at = now()
            """, new { leagueId, to }, cancellationToken: ct));
    }

    /// <summary>Anchor rates as of the last hour before <paramref name="before"/> (carry-forward seed).</summary>
    public async Task<AnchorRates> RatesBeforeAsync(int leagueId, DateTime before, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        var rows = (await c.QueryAsync<(string name, double value)>(new CommandDefinition("""
            SELECT DISTINCT ON (name) name, value FROM index_hour
            WHERE league_id = @leagueId AND name IN ('div_ex', 'chaos_ex') AND hour < @before
            ORDER BY name, hour DESC
            """, new { leagueId, before }, cancellationToken: ct))).ToDictionary(r => r.name, r => r.value);
        return new AnchorRates(rows.TryGetValue("div_ex", out var d) ? d : null, rows.TryGetValue("chaos_ex", out var x) ? x : null, false, false);
    }

    /// <summary>Streams the league's market rows from <paramref name="from"/>, grouped by hour, in order.</summary>
    public async IAsyncEnumerable<(DateTime hour, List<PairObs> obs)> MarketHoursAsync(
        int leagueId, DateTime from, [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            SELECT hour, item_id, quote_id, vol_item, vol_quote, stock_item_hi, stock_quote_hi, lo_item, lo_quote, hi_item, hi_quote
            FROM market_hour WHERE league_id = @leagueId AND hour >= @from ORDER BY hour
            """, c);
        cmd.Parameters.AddWithValue("leagueId", leagueId);
        cmd.Parameters.AddWithValue("from", from);
        cmd.CommandTimeout = 0;
        await using var r = await cmd.ExecuteReaderAsync(ct);
        DateTime? cur = null;
        var list = new List<PairObs>();
        while (await r.ReadAsync(ct))
        {
            var h = r.GetDateTime(0);
            if (cur is not null && h != cur)
            {
                yield return (cur.Value, list);
                list = [];
            }
            cur = h;
            list.Add(new PairObs(r.GetInt32(1), r.GetInt32(2), r.GetInt64(3), r.GetInt64(4), r.GetInt64(5), r.GetInt64(6),
                r.GetInt64(7), r.GetInt64(8), r.GetInt64(9), r.GetInt64(10)));
        }
        if (cur is not null) yield return (cur.Value, list);
    }

    public async Task DeleteFromAsync(int leagueId, DateTime from, DateTime candleFrom, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        var p = new { leagueId, from, candleFrom };
        await c.ExecuteAsync(new CommandDefinition("DELETE FROM price_hour WHERE league_id = @leagueId AND hour >= @from", p, tx, 0, cancellationToken: ct));
        await c.ExecuteAsync(new CommandDefinition("DELETE FROM index_hour WHERE league_id = @leagueId AND hour >= @from", p, tx, 0, cancellationToken: ct));
        await c.ExecuteAsync(new CommandDefinition("DELETE FROM item_stat WHERE league_id = @leagueId AND hour >= @from", p, tx, 0, cancellationToken: ct));
        await c.ExecuteAsync(new CommandDefinition("DELETE FROM candle WHERE league_id = @leagueId AND ts >= @candleFrom", p, tx, 0, cancellationToken: ct));
        await tx.CommitAsync(ct);
    }

    public sealed class PriceWriter : IAsyncDisposable
    {
        private readonly NpgsqlConnection _c;
        private readonly NpgsqlBinaryImporter _prices;
        private readonly int _league;

        private PriceWriter(NpgsqlConnection c, NpgsqlBinaryImporter prices, int league) { _c = c; _prices = prices; _league = league; }

        public static async Task<PriceWriter> OpenAsync(Db db, int league, CancellationToken ct)
        {
            var c = await db.OpenAsync(ct);
            var p = await c.BeginBinaryImportAsync("""
                COPY price_hour (league_id, item_id, hour, price_ex, price_div, price_chaos, vol_item, vol_ex, via_id, n_pairs, band_rel, stock_item, confidence)
                FROM STDIN (FORMAT BINARY)
                """, ct);
            return new PriceWriter(c, p, league);
        }

        public async Task WriteAsync(DateTime hour, PricePoint x, CancellationToken ct)
        {
            await _prices.StartRowAsync(ct);
            await _prices.WriteAsync(_league, NpgsqlDbType.Integer, ct);
            await _prices.WriteAsync(x.Item, NpgsqlDbType.Integer, ct);
            await _prices.WriteAsync(hour, NpgsqlDbType.TimestampTz, ct);
            await _prices.WriteAsync(x.PriceEx, NpgsqlDbType.Double, ct);
            await _prices.WriteAsync(x.PriceDiv, NpgsqlDbType.Double, ct);
            await _prices.WriteAsync(x.PriceChaos, NpgsqlDbType.Double, ct);
            await _prices.WriteAsync(x.VolItem, NpgsqlDbType.Bigint, ct);
            await _prices.WriteAsync(x.VolEx, NpgsqlDbType.Double, ct);
            await _prices.WriteAsync(x.ViaId, NpgsqlDbType.Integer, ct);
            await _prices.WriteAsync((short)Math.Min(short.MaxValue, x.NPairs), NpgsqlDbType.Smallint, ct);
            await _prices.WriteAsync((float)x.BandRel, NpgsqlDbType.Real, ct);
            await _prices.WriteAsync(x.StockItem, NpgsqlDbType.Bigint, ct);
            await _prices.WriteAsync((float)x.Confidence, NpgsqlDbType.Real, ct);
        }

        public async Task CompleteAsync(CancellationToken ct) => await _prices.CompleteAsync(ct);

        public async ValueTask DisposeAsync()
        {
            await _prices.DisposeAsync();
            await _c.DisposeAsync();
        }
    }

    public async Task WriteIndexAsync(int leagueId, IEnumerable<(DateTime hour, string name, double value)> rows, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await using var w = await c.BeginBinaryImportAsync("COPY index_hour (league_id, name, hour, value) FROM STDIN (FORMAT BINARY)", ct);
        foreach (var (hour, name, value) in rows)
        {
            if (!double.IsFinite(value)) continue;
            await w.StartRowAsync(ct);
            await w.WriteAsync(leagueId, NpgsqlDbType.Integer, ct);
            await w.WriteAsync(name, NpgsqlDbType.Text, ct);
            await w.WriteAsync(hour, NpgsqlDbType.TimestampTz, ct);
            await w.WriteAsync(value, NpgsqlDbType.Double, ct);
        }
        await w.CompleteAsync(ct);
    }

    /// <summary>Streams the league's price rows from <paramref name="from"/>, grouped by item, each group ordered by hour.</summary>
    public async IAsyncEnumerable<(int item, List<PriceRow> rows)> PricesByItemAsync(
        int leagueId, DateTime from, [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            SELECT item_id, hour, price_ex, price_div, price_chaos, vol_item, vol_ex, stock_item, confidence
            FROM price_hour WHERE league_id = @leagueId AND hour >= @from ORDER BY item_id, hour
            """, c);
        cmd.Parameters.AddWithValue("leagueId", leagueId);
        cmd.Parameters.AddWithValue("from", from);
        cmd.CommandTimeout = 0;
        await using var r = await cmd.ExecuteReaderAsync(ct);
        int? cur = null;
        var list = new List<PriceRow>();
        while (await r.ReadAsync(ct))
        {
            var item = r.GetInt32(0);
            if (cur is not null && item != cur)
            {
                yield return (cur.Value, list);
                list = [];
            }
            cur = item;
            list.Add(new PriceRow(item, r.GetDateTime(1), r.GetDouble(2), r.GetDouble(3), r.GetDouble(4), r.GetInt64(5), r.GetDouble(6), r.GetInt64(7), r.GetFloat(8)));
        }
        if (cur is not null) yield return (cur.Value, list);
    }

    public async Task WriteStatsAsync(int leagueId, IEnumerable<(int item, ItemStat s)> stats, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await using var w = await c.BeginBinaryImportAsync("""
            COPY item_stat (league_id, item_id, hour, price_div, price_ex, chg_1h, chg_24h, chg_7d, vol_24h_item, vol_24h_ex,
              hours_traded_24h, stock_item, stock_chg_24h, z_value, rsi_14, ma_24h_div, ma_7d_div, confidence)
            FROM STDIN (FORMAT BINARY)
            """, ct);
        foreach (var (item, s) in stats)
        {
            await w.StartRowAsync(ct);
            await w.WriteAsync(leagueId, NpgsqlDbType.Integer, ct);
            await w.WriteAsync(item, NpgsqlDbType.Integer, ct);
            await w.WriteAsync(DateTimeOffset.FromUnixTimeSeconds(s.Hour).UtcDateTime, NpgsqlDbType.TimestampTz, ct);
            await w.WriteAsync(s.PriceDiv, NpgsqlDbType.Double, ct);
            await w.WriteAsync(s.PriceEx, NpgsqlDbType.Double, ct);
            await WriteNullable(w, s.Chg1h, ct);
            await WriteNullable(w, s.Chg24h, ct);
            await WriteNullable(w, s.Chg7d, ct);
            await w.WriteAsync(s.Vol24hItem, NpgsqlDbType.Bigint, ct);
            await w.WriteAsync(s.Vol24hEx, NpgsqlDbType.Double, ct);
            await w.WriteAsync((short)s.HoursTraded24h, NpgsqlDbType.Smallint, ct);
            await w.WriteAsync(s.Stock, NpgsqlDbType.Bigint, ct);
            await WriteNullable(w, s.StockChg24h, ct);
            await WriteNullable(w, s.ZValue, ct);
            await WriteNullable(w, s.Rsi14, ct);
            await WriteNullable(w, s.Ma24hDiv, ct);
            await WriteNullable(w, s.Ma7dDiv, ct);
            await w.WriteAsync((float)s.Confidence, NpgsqlDbType.Real, ct);
        }
        await w.CompleteAsync(ct);
    }

    private static async Task WriteNullable(NpgsqlBinaryImporter w, double? v, CancellationToken ct)
    {
        if (v is double d && double.IsFinite(d)) await w.WriteAsync(d, NpgsqlDbType.Double, ct);
        else await w.WriteNullAsync(ct);
    }

    public async Task WriteCandlesAsync(int leagueId, IEnumerable<(int item, string interval, Candle c)> candles, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await using var w = await c.BeginBinaryImportAsync("""
            COPY candle (league_id, item_id, interval, ts, o_ex, h_ex, l_ex, c_ex, o_div, h_div, l_div, c_div,
              o_chaos, h_chaos, l_chaos, c_chaos, vol_item, vol_ex, stock_item)
            FROM STDIN (FORMAT BINARY)
            """, ct);
        foreach (var (item, interval, k) in candles)
        {
            await w.StartRowAsync(ct);
            await w.WriteAsync(leagueId, NpgsqlDbType.Integer, ct);
            await w.WriteAsync(item, NpgsqlDbType.Integer, ct);
            await w.WriteAsync(interval, NpgsqlDbType.Text, ct);
            await w.WriteAsync(DateTimeOffset.FromUnixTimeSeconds(k.Ts).UtcDateTime, NpgsqlDbType.TimestampTz, ct);
            foreach (var o in new[] { k.Ex, k.Div, k.Chaos })
            {
                await w.WriteAsync(o.Open, NpgsqlDbType.Double, ct);
                await w.WriteAsync(o.High, NpgsqlDbType.Double, ct);
                await w.WriteAsync(o.Low, NpgsqlDbType.Double, ct);
                await w.WriteAsync(o.Close, NpgsqlDbType.Double, ct);
            }
            await w.WriteAsync(k.VolItem, NpgsqlDbType.Bigint, ct);
            await w.WriteAsync(k.VolEx, NpgsqlDbType.Double, ct);
            await w.WriteAsync(k.Stock, NpgsqlDbType.Bigint, ct);
        }
        await w.CompleteAsync(ct);
    }

    /// <summary>Whether the league has latest rows derived before the Exalted or Chaos signals existed.</summary>
    public async Task<bool> MissingExSignalsAsync(int leagueId, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<bool>(new CommandDefinition(
            "SELECT EXISTS (SELECT 1 FROM item_latest WHERE league_id = @leagueId AND (signals_ex IS NULL OR signals_chaos IS NULL))", new { leagueId }, cancellationToken: ct));
    }

    /// <summary>Whether the long-term tables were built before they were also measured in Exalted and Chaos.</summary>
    public async Task<bool> MissingExLongTermAsync(CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<bool>(new CommandDefinition(
            "SELECT EXISTS (SELECT 1 FROM longterm_item) AND NOT EXISTS (SELECT 1 FROM longterm_item WHERE unit = 'chaos')", cancellationToken: ct));
    }

    /// <summary>Whether the lifecycle tables were built before they held Chaos prices.</summary>
    public async Task<bool> MissingChaosLifecycleAsync(CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<bool>(new CommandDefinition(
            "SELECT EXISTS (SELECT 1 FROM lifecycle_value) AND NOT EXISTS (SELECT 1 FROM lifecycle_value WHERE price_chaos > 0)", cancellationToken: ct));
    }

    public async Task SetExSignalsAsync(int leagueId, IReadOnlyCollection<(int item, string ex, string chaos)> rows, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("""
            UPDATE item_latest l SET signals_ex = x.ex::jsonb, signals_chaos = x.chaos::jsonb FROM unnest(@items, @exs, @chaoss) AS x(item, ex, chaos)
            WHERE l.league_id = @leagueId AND l.item_id = x.item
            """, new { leagueId, items = rows.Select(r => r.item).ToArray(), exs = rows.Select(r => r.ex).ToArray(), chaoss = rows.Select(r => r.chaos).ToArray() },
            cancellationToken: ct));
    }

    public async Task UpsertLatestAsync(int leagueId, IEnumerable<(int item, DateTime hour, string statJson, double[] spark, string? signalsEx, string? signalsChaos)> rows, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await c.ExecuteAsync("CREATE TEMP TABLE tmp_latest (LIKE item_latest) ON COMMIT DROP", transaction: tx);
        await using (var w = await c.BeginBinaryImportAsync("COPY tmp_latest (league_id, item_id, hour, stat, spark_div, signals_ex, signals_chaos) FROM STDIN (FORMAT BINARY)", ct))
        {
            foreach (var (item, hour, json, spark, signalsEx, signalsChaos) in rows)
            {
                await w.StartRowAsync(ct);
                await w.WriteAsync(leagueId, NpgsqlDbType.Integer, ct);
                await w.WriteAsync(item, NpgsqlDbType.Integer, ct);
                await w.WriteAsync(hour, NpgsqlDbType.TimestampTz, ct);
                await w.WriteAsync(json, NpgsqlDbType.Jsonb, ct);
                await w.WriteAsync(spark, NpgsqlDbType.Array | NpgsqlDbType.Double, ct);
                if (signalsEx is null) await w.WriteNullAsync(ct); else await w.WriteAsync(signalsEx, NpgsqlDbType.Jsonb, ct);
                if (signalsChaos is null) await w.WriteNullAsync(ct); else await w.WriteAsync(signalsChaos, NpgsqlDbType.Jsonb, ct);
            }
            await w.CompleteAsync(ct);
        }
        await c.ExecuteAsync("""
            INSERT INTO item_latest SELECT * FROM tmp_latest
            ON CONFLICT (league_id, item_id) DO UPDATE SET hour = excluded.hour, stat = excluded.stat, spark_div = excluded.spark_div, signals_ex = excluded.signals_ex,
                signals_chaos = excluded.signals_chaos
            """, transaction: tx);
        await tx.CommitAsync(ct);
    }

    public async Task<List<(DateTime hour, double value)>> IndexSeriesAsync(int leagueId, string name, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<(DateTime, double)>(new CommandDefinition(
            "SELECT hour, value FROM index_hour WHERE league_id = @leagueId AND name = @name ORDER BY hour",
            new { leagueId, name }, cancellationToken: ct))).AsList();
    }

    public async Task ReplaceCurveAsync(int targetLeagueId, string series, IReadOnlyList<EnvelopePoint> points, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await c.ExecuteAsync("DELETE FROM league_curve WHERE target_league_id = @targetLeagueId AND series = @series",
            new { targetLeagueId, series }, tx);
        await using (var w = await c.BeginBinaryImportAsync(
            "COPY league_curve (target_league_id, series, age_h, median, lo, hi, n) FROM STDIN (FORMAT BINARY)", ct))
        {
            foreach (var p in points)
            {
                await w.StartRowAsync(ct);
                await w.WriteAsync(targetLeagueId, NpgsqlDbType.Integer, ct);
                await w.WriteAsync(series, NpgsqlDbType.Text, ct);
                await w.WriteAsync(p.AgeHours, NpgsqlDbType.Integer, ct);
                await w.WriteAsync(p.Median, NpgsqlDbType.Double, ct);
                await w.WriteAsync(p.Lo, NpgsqlDbType.Double, ct);
                await w.WriteAsync(p.Hi, NpgsqlDbType.Double, ct);
                await w.WriteAsync((short)p.N, NpgsqlDbType.Smallint, ct);
            }
            await w.CompleteAsync(ct);
        }
        await tx.CommitAsync(ct);
    }

    /// <summary>Replaces all lifecycle tables in one transaction.</summary>
    public async Task ReplaceLifecycleAsync(
        IEnumerable<(int league, int item, PhaseValue v)> values,
        IEnumerable<(bool hc, int item, PhaseAggregate a)> aggs,
        IEnumerable<(bool hc, int item, PhaseMove m)> moves,
        CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await c.ExecuteAsync("TRUNCATE lifecycle_value, lifecycle_agg, lifecycle_move", transaction: tx);

        await using (var w = await c.BeginBinaryImportAsync("COPY lifecycle_value (league_id, item_id, phase, price_div, price_ex, vol_div, hours_traded, suspect, price_chaos) FROM STDIN (FORMAT BINARY)", ct))
        {
            foreach (var (league, item, v) in values)
            {
                await w.StartRowAsync(ct);
                await w.WriteAsync(league, NpgsqlDbType.Integer, ct);
                await w.WriteAsync(item, NpgsqlDbType.Integer, ct);
                await w.WriteAsync((short)v.Phase, NpgsqlDbType.Smallint, ct);
                await w.WriteAsync(v.PriceDiv, NpgsqlDbType.Double, ct);
                await w.WriteAsync(v.PriceEx, NpgsqlDbType.Double, ct);
                await w.WriteAsync(v.VolDiv, NpgsqlDbType.Double, ct);
                await w.WriteAsync(v.HoursTraded, NpgsqlDbType.Integer, ct);
                if (v.Suspect is null) await w.WriteNullAsync(ct); else await w.WriteAsync(v.Suspect, NpgsqlDbType.Text, ct);
                await w.WriteAsync(v.PriceChaos, NpgsqlDbType.Double, ct);
            }
            await w.CompleteAsync(ct);
        }
        await using (var w = await c.BeginBinaryImportAsync("COPY lifecycle_agg (hardcore, item_id, phase, median_idx, lo_idx, hi_idx, median_div, median_ex, n, median_chaos) FROM STDIN (FORMAT BINARY)", ct))
        {
            foreach (var (hc, item, a) in aggs)
            {
                await w.StartRowAsync(ct);
                await w.WriteAsync(hc, NpgsqlDbType.Boolean, ct);
                await w.WriteAsync(item, NpgsqlDbType.Integer, ct);
                await w.WriteAsync((short)a.Phase, NpgsqlDbType.Smallint, ct);
                await w.WriteAsync(a.MedianIndex, NpgsqlDbType.Double, ct);
                await w.WriteAsync(a.LoIndex, NpgsqlDbType.Double, ct);
                await w.WriteAsync(a.HiIndex, NpgsqlDbType.Double, ct);
                await w.WriteAsync(a.MedianDiv, NpgsqlDbType.Double, ct);
                await w.WriteAsync(a.MedianEx, NpgsqlDbType.Double, ct);
                await w.WriteAsync((short)a.N, NpgsqlDbType.Smallint, ct);
                await w.WriteAsync(a.MedianChaos, NpgsqlDbType.Double, ct);
            }
            await w.CompleteAsync(ct);
        }
        await using (var w = await c.BeginBinaryImportAsync("COPY lifecycle_move (hardcore, item_id, from_phase, to_phase, median_div, lo_div, hi_div, median_ex, lo_ex, hi_ex, n, agree, excluded, agree_ex, median_chaos, lo_chaos, hi_chaos, agree_chaos) FROM STDIN (FORMAT BINARY)", ct))
        {
            foreach (var (hc, item, m) in moves)
            {
                await w.StartRowAsync(ct);
                await w.WriteAsync(hc, NpgsqlDbType.Boolean, ct);
                await w.WriteAsync(item, NpgsqlDbType.Integer, ct);
                await w.WriteAsync((short)m.FromPhase, NpgsqlDbType.Smallint, ct);
                await w.WriteAsync((short)m.ToPhase, NpgsqlDbType.Smallint, ct);
                await w.WriteAsync(m.MedianDiv, NpgsqlDbType.Double, ct);
                await w.WriteAsync(m.LoDiv, NpgsqlDbType.Double, ct);
                await w.WriteAsync(m.HiDiv, NpgsqlDbType.Double, ct);
                await w.WriteAsync(m.MedianEx, NpgsqlDbType.Double, ct);
                await w.WriteAsync(m.LoEx, NpgsqlDbType.Double, ct);
                await w.WriteAsync(m.HiEx, NpgsqlDbType.Double, ct);
                await w.WriteAsync((short)m.N, NpgsqlDbType.Smallint, ct);
                await w.WriteAsync((float)m.Agree, NpgsqlDbType.Real, ct);
                await w.WriteAsync((short)m.Excluded, NpgsqlDbType.Smallint, ct);
                await w.WriteAsync((float)m.AgreeEx, NpgsqlDbType.Real, ct);
                await w.WriteAsync(m.MedianChaos, NpgsqlDbType.Double, ct);
                await w.WriteAsync(m.LoChaos, NpgsqlDbType.Double, ct);
                await w.WriteAsync(m.HiChaos, NpgsqlDbType.Double, ct);
                await w.WriteAsync((float)m.AgreeChaos, NpgsqlDbType.Real, ct);
            }
            await w.CompleteAsync(ct);
        }
        await tx.CommitAsync(ct);
    }

    /// <summary>Daily candles of a league, grouped by item (ordered by day).</summary>
    public async Task<Dictionary<int, List<DailyObs>>> DailyByItemAsync(int leagueId, DateTime from, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        // Daily price = median of the day's hourly prices (the 1d candle close is just the day's last hour, too noisy in thin markets).
        var rows = await c.QueryAsync<(int item, DateTime ts, double div, double ex, double chaos, double volEx)>(new CommandDefinition("""
            SELECT item_id, date_trunc('day', hour) AS ts,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY price_div)   AS div,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY price_ex)    AS ex,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY price_chaos) AS chaos,
                   sum(vol_ex) AS vol_ex
            FROM price_hour
            WHERE league_id = @leagueId AND hour >= @from
            GROUP BY item_id, date_trunc('day', hour) ORDER BY item_id, ts
            """, new { leagueId, from }, commandTimeout: 0, cancellationToken: ct));
        return rows.GroupBy(r => r.item).ToDictionary(g => g.Key, g => g.Select(r =>
        {
            var divEx = r.div > 0 ? r.ex / r.div : 0;
            return new DailyObs(new DateTimeOffset(DateTime.SpecifyKind(r.ts, DateTimeKind.Utc)).ToUnixTimeSeconds(), r.div, r.ex, r.chaos, divEx > 0 ? r.volEx / divEx : 0);
        }).ToList());
    }

    public async Task ReplaceLongTermAsync(int leagueId, string segment, string unit,
        IEnumerable<(int item, ItemLongTerm s)> items, IEnumerable<(int item, HoldStats h)> holds, IEnumerable<(int item, EventEffect e)> events,
        CancellationToken ct = default)
    {
        static DateTime D(long unix) => DateTimeOffset.FromUnixTimeSeconds(unix).UtcDateTime;
        static double? F(double v) => double.IsFinite(v) ? v : null;
        await using var c = await db.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        var key = new { leagueId, segment, unit };
        foreach (var t in new[] { "longterm_item", "longterm_hold", "longterm_event" })
            await c.ExecuteAsync($"DELETE FROM {t} WHERE league_id = @leagueId AND segment = @segment AND unit = @unit", key, tx);
        await c.ExecuteAsync("""
            INSERT INTO longterm_item VALUES (@leagueId, @segment, @item, @first, @last, @days, @cagrDiv, @cagrEx, @vol, @dd, @volDiv, @lastDiv, @lastEx, @unit)
            """, items.Select(x => new { leagueId, segment, unit, x.item, first = D(x.s.FirstDay), last = D(x.s.LastDay), days = x.s.DaysTraded,
                cagrDiv = F(x.s.CagrDiv), cagrEx = F(x.s.CagrEx), vol = F(x.s.AnnVol), dd = F(x.s.MaxDrawdown), volDiv = F(x.s.MedianVolDivPerDay),
                lastDiv = F(x.s.LastDiv), lastEx = F(x.s.LastEx) }), tx);
        await c.ExecuteAsync("""
            INSERT INTO longterm_hold VALUES (@leagueId, @segment, @item, @h, @w, @n, @med, @p10, @p90, @hit, @medEx, @hitEx, @medChaos, @unit)
            """, holds.Select(x => new { leagueId, segment, unit, x.item, h = x.h.HorizonDays, w = x.h.Windows, n = x.h.EffectiveN,
                med = x.h.MedianDiv, p10 = x.h.P10Div, p90 = x.h.P90Div, hit = x.h.HitDiv, medEx = F(x.h.MedianEx), hitEx = F(x.h.HitEx), medChaos = F(x.h.MedianChaos) }), tx);
        await c.ExecuteAsync("""
            INSERT INTO longterm_event VALUES (@leagueId, @segment, @item, @kind, @n, @med, @lo, @hi, @agree, @unit)
            """, events.Select(x => new { leagueId, segment, unit, x.item, kind = x.e.Kind, n = x.e.Events, med = x.e.MedianDiv, lo = x.e.LoDiv, hi = x.e.HiDiv, agree = x.e.Agree }), tx);
        await tx.CommitAsync(ct);
    }
}
