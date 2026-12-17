using System.Text.Json;
using Dapper;
using Ledger.Core;
using Ledger.Core.Analytics;
using Ledger.Data;
using Microsoft.Extensions.Logging;

namespace Ledger.Ingest.Backtesting;

/// <summary>Runs the cross-league backtest on softcore past leagues (those with lifecycle data) for exchange items
/// and for uniques (poe2scout), and replaces the backtest_* tables. Pure maths lives in <see cref="Backtest"/>.</summary>
public sealed class BacktestRunner(Db db, Scout.ScoutSync scout, ILogger<BacktestRunner> log)
{
    public static string ModeKey(BacktestMode m) => m == BacktestMode.LeaveOneOut ? "loo" : "forward";

    /// <summary>True when the stored backtest predates the Exalted or Chaos one (right after the upgrade).</summary>
    public async Task<bool> MissingUnitAsync(CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<bool>(new CommandDefinition(
            "SELECT EXISTS (SELECT 1 FROM backtest_summary) AND NOT EXISTS (SELECT 1 FROM backtest_summary WHERE unit = 'chaos')", cancellationToken: ct));
    }

    public async Task<(int predictions, int picks, int holds)> RunAsync(CancellationToken ct = default)
    {
        List<(int league, int item, short phase, double pd, double pe, double vol, int hours, string? suspect, double pc)> rows;
        Dictionary<int, string> names;
        List<int> order;
        (int, int, int)? anchors;
        await using (var c = await db.OpenAsync(ct))
        {
            rows = (await c.QueryAsync<(int, int, short, double, double, double, int, string?, double)>(new CommandDefinition("""
                SELECT v.league_id, v.item_id, v.phase, v.price_div, v.price_ex, v.vol_div, v.hours_traded, v.suspect, v.price_chaos
                FROM lifecycle_value v JOIN league l ON l.id = v.league_id WHERE NOT l.hardcore
                """, cancellationToken: ct, commandTimeout: 120))).ToList();
            order = (await c.QueryAsync<int>(new CommandDefinition(
                "SELECT id FROM league WHERE NOT hardcore ORDER BY coalesce(start_utc, first_hour)", cancellationToken: ct))).ToList();
            names = (await c.QueryAsync<(int id, string name)>(new CommandDefinition(
                "SELECT id, coalesce(name, path) FROM item", cancellationToken: ct))).ToDictionary(x => x.id, x => x.name);
            var ids = (await c.QueryAsync<(int id, string path)>(new CommandDefinition(
                "SELECT id, path FROM item WHERE path = ANY(@paths)",
                new { paths = new[] { Anchors.Divine.Value, Anchors.Exalted.Value, Anchors.Chaos.Value } }, cancellationToken: ct))).ToDictionary(x => x.path, x => x.id);
            anchors = ids.TryGetValue(Anchors.Divine.Value, out var d) && ids.TryGetValue(Anchors.Exalted.Value, out var e) && ids.TryGetValue(Anchors.Chaos.Value, out var ch)
                ? (d, e, ch) : null;
        }
        var currencyLeagues = rows.GroupBy(r => r.league).OrderBy(g => order.IndexOf(g.Key))
            .Select(g => (g.Key, (IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>>)g.GroupBy(r => r.item).ToDictionary(x => x.Key,
                x => (IReadOnlyList<PhaseValue>)x.Select(r => new PhaseValue(r.phase, r.pd, r.pe, r.vol, r.hours, r.suspect, r.pc)).OrderBy(v => v.Phase).ToList())))
            .ToList();
        var uniqueLeagues = await scout.PhaseValuesAsync(false, ct);

        await using var conn = await db.OpenAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await conn.ExecuteAsync("TRUNCATE backtest_prediction, backtest_pick, backtest_hold, backtest_summary", transaction: tx);
        var total = (predictions: 0, picks: 0, holds: 0);
        // Once per unit: against holding Divines, Exalted and Chaos. Prices and anchors rotate into the unit's roles.
        foreach (var unit in Unit.All)
        {
            using var inUnit = Unit.Use(unit);
            var r = await WriteAsync(conn, tx, unit,
                Backtest.Run(Backtest.InUnit(currencyLeagues), names, anchors is var (dv, xa, cs) ? Unit.Roles(dv, xa, cs) : null),
                Backtest.Run(Backtest.InUnit(uniqueLeagues), new Dictionary<int, string>(), null).Predictions);
            total = (total.predictions + r.predictions, total.picks + r.picks, total.holds + r.holds);
        }
        await tx.CommitAsync(ct);
        return total;
    }

    private async Task<(int predictions, int picks, int holds)> WriteAsync(Npgsql.NpgsqlConnection conn, Npgsql.NpgsqlTransaction tx, string unit,
        (List<BacktestPrediction> Predictions, List<BacktestPick> Picks, List<BacktestHold> Holds) currency, List<BacktestPrediction> up)
    {
        var (cp, picks, holds) = currency;
        foreach (var (kind, preds) in new[] { ("currency", cp), ("unique", up) })
            await conn.ExecuteAsync("""
                INSERT INTO backtest_prediction (unit, kind, mode, league_id, item_id, from_phase, to_phase, predicted, lo, hi, n, agree, actual)
                VALUES (@unit, @kind, @mode, @League, @ItemId, @f, @t, @Predicted, @Lo, @Hi, @n, @Agree, @Actual)
                """, preds.Select(p => new { unit, kind, mode = ModeKey(p.Mode), p.League, p.ItemId, f = (short)p.From, t = (short)p.To,
                    p.Predicted, p.Lo, p.Hi, n = (short)p.N, Agree = (float)p.Agree, p.Actual }), tx);
        await conn.ExecuteAsync("""
            INSERT INTO backtest_pick (unit, mode, league_id, item_id, from_phase, to_phase, list, side, expected, actual, gain)
            VALUES (@unit, @mode, @League, @ItemId, @f, @t, @Kind, @side, @Expected, @Actual, @Gain)
            """, picks.Select(p => new { unit, mode = ModeKey(p.Mode), p.League, p.ItemId, f = (short)p.From, t = (short)p.To, p.Kind,
                side = p.Side == AdviceSide.Buy ? "buy" : "sell", p.Expected, p.Actual, p.Gain }), tx);
        await conn.ExecuteAsync("""
            INSERT INTO backtest_hold (unit, mode, league_id, from_phase, to_phase, item_id, vs_div, net) VALUES (@unit, @mode, @League, @f, @t, @ItemId, @VsDiv, @Net)
            """, holds.Select(h => new { unit, mode = ModeKey(h.Mode), h.League, f = (short)h.From, t = (short)h.To, h.ItemId, h.VsDiv, h.Net }), tx);

        var summaries = new List<object>();
        foreach (var (kind, preds, pk, hd) in new[] { ("currency", cp, picks, holds), ("unique", up, [], []) })
            foreach (var mode in Enum.GetValues<BacktestMode>())
            {
                var spans = preds.Where(p => p.Mode == mode).Select(p => (p.From, p.To)).Distinct().Append((-1, -1));
                foreach (var (f, t) in spans)
                {
                    bool In(int pf, int pt) => f < 0 || (pf == f && pt == t);
                    var stats = Backtest.Summarize(
                        preds.Where(p => p.Mode == mode && In(p.From, p.To)).ToList(),
                        pk.Where(p => p.Mode == mode && In(p.From, p.To)).ToList(),
                        hd.Where(h => h.Mode == mode && In(h.From, h.To)).ToList());
                    summaries.Add(new { unit, kind, mode = ModeKey(mode), f = (short)f, t = (short)t, stats = JsonSerializer.Serialize(stats, Json) });
                }
            }
        await conn.ExecuteAsync("INSERT INTO backtest_summary (unit, kind, mode, from_phase, to_phase, stats) VALUES (@unit, @kind, @mode, @f, @t, @stats::jsonb)", summaries, tx);
        log.LogInformation("source={Source} unit={Unit}: {Currency} currency and {Unique} unique predictions, {Picks} picks, {Holds} hold picks",
            "backtest", unit, cp.Count, up.Count, picks.Count, holds.Count);
        return (cp.Count + up.Count, picks.Count, holds.Count);
    }

    public static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    };
}
