using System.IO.Compression;
using Dapper;

namespace Ledger.Data;

/// <summary>
/// Frozen copies of what cannot be rebuilt from the raw files on disk (poe.ninja snapshots, the advice log, patch
/// caveats, profiles) and of every derived prior (lifecycle, curves, long-term, poe2scout unique moves), as gzipped CSV
/// under <c>&lt;DataDir&gt;/../snapshots/&lt;date&gt;-&lt;label&gt;/</c>. Taken before and after a patch for re-analysis. The hourly
/// market tables are not copied: <c>ledger derive --full</c> rebuilds them from data/raw/cx.
/// </summary>
public sealed class Snapshots(Db db, RawStore raw)
{
    public static readonly string[] Tables =
    [
        "league", "item", "item_caveat", "advice_log", "profile", "holding",
        "ninja_snapshot", "ninja_item_snapshot",
        "lifecycle_value", "lifecycle_move", "lifecycle_agg", "league_curve",
        "longterm_item", "longterm_event", "longterm_hold",
        "scout_unique", "scout_unique_day", "unique_lifecycle_move",
        "backtest_prediction", "backtest_pick", "backtest_hold", "backtest_summary",
        "game_base", "raw_hour",
    ];

    public string Dir => Path.GetFullPath(Path.Combine(raw.Root, "..", "snapshots"));

    public async Task<(string Path, List<(string Table, long Rows, long Bytes)> Files)> TakeAsync(string label, DateTimeOffset now, CancellationToken ct = default)
    {
        var safe = string.Concat(label.Select(ch => char.IsLetterOrDigit(ch) || ch is '.' or '-' or '_' ? ch : '-'));
        var dir = Path.Combine(Dir, $"{now.UtcDateTime:yyyy-MM-dd}-{safe}");
        Directory.CreateDirectory(dir);
        var files = new List<(string, long, long)>();
        await using var c = await db.OpenAsync(ct);
        var existing = (await c.QueryAsync<string>("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).ToHashSet();
        foreach (var t in Tables.Where(existing.Contains))
        {
            var path = Path.Combine(dir, t + ".csv.gz");
            long rows = 0;
            await using (var file = File.Create(path))
            await using (var gz = new GZipStream(file, CompressionLevel.SmallestSize))
            await using (var w = new StreamWriter(gz))
            using (var reader = await c.BeginTextExportAsync($"COPY {t} TO STDOUT WITH (FORMAT csv, HEADER)", ct))
            {
                var first = true;
                while (await reader.ReadLineAsync(ct) is { } line)
                {
                    await w.WriteLineAsync(line);
                    if (!first) rows++;
                    first = false;
                }
            }
            files.Add((t, rows, new FileInfo(path).Length));
        }
        await File.WriteAllLinesAsync(Path.Combine(dir, "MANIFEST.txt"),
        [
            $"label: {label}", $"taken: {now:O}", $"raw files: {raw.Root} (kept forever; not copied)",
            "rebuild market tables: ledger derive --full", "",
            .. files.Select(f => $"{f.Item1}\t{f.Item2} rows\t{f.Item3} bytes"),
        ], ct);
        return (dir, files);
    }
}
