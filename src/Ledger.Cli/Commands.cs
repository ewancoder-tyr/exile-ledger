using System.Globalization;
using Ledger.Core;
using Ledger.Data;
using Ledger.Ingest.Cx;
using Microsoft.Extensions.DependencyInjection;

namespace Ledger.Cli;

public sealed partial class Commands(IServiceProvider sp, TextWriter @out)
{
    public static void PrintHelp(TextWriter o) => o.WriteLine("""
        ledger — exile-ledger control

          backfill [--from <unix|yyyy-MM-ddTHH>] [--no-normalize]
                                  fetch every CX hour up to the head (resumable)
          retry-failed            re-fetch hours recorded as missing or error
          normalize [--reset]     (re)build market_hour from raw files
          derive [--full]         rebuild prices, candles, stats, indices and envelopes
          derive --lifecycle      rebuild only the lifecycle tables (phase values, suspect flags, moves)
          names                   map item names from poe.ninja and store a snapshot
          unmapped                list item paths without a display name
          status                  backfill and normalization progress
          gamedata [--force]      load item names, groups and drop levels from the game-data export
          backtest                predict each past league from the others and score it (currency, uniques, hold picks)
          snapshot <label>        freeze priors, poe.ninja history and advice log to data/snapshots/<date>-<label> (gzipped CSV)
          caveat                  list patch-note caveats
          caveat add <item|"unique:Name"> <stale|nerf|buff|rework|new|removed|market> "<note>" [--ru "<Russian note>"] [--source "<patch line>"] [--url U] [--patch 1.0.0]
          caveat off|on <id>      retire or restore a caveat
          scout [--max N]         past-league unique prices from poe2scout (supplementary; ~2,000 requests the first time, 1 per 2 s)
          filters [--force]       download NeverSink's PoE2 filter (all strictness levels) as the loot-filter base
          hold                    show holdings (of the local user, id 1)
          hold set <text>         replace holdings: hold set divine 12, exalted 340, "omen of light" 1
          hold add <text>         change only the listed items (qty 0 removes one)
          hold clear              forget all holdings
          profile                 show the player profile (JSON)
          profile set <json>      merge JSON fields into the profile, e.g. profile set '{"characterLevel":24}'
          league-end <name|id> <yyyy-MM-ddTHH:mm|none>
                                  record a league's announced end (UTC); advice never looks past it
        """);

    public async Task<int> RunAsync(string[] args, CancellationToken ct)
    {
        var opts = Options.Parse(args.Skip(1));
        return args[0] switch
        {
            "backfill" => await BackfillAsync(opts, ct),
            "retry-failed" => await RetryFailedAsync(ct),
            "normalize" => await NormalizeAsync(opts, ct),
            "status" => await StatusAsync(ct),
            "derive" => await DeriveAsync(opts, ct),
            "names" => await NamesAsync(ct),
            "unmapped" => await UnmappedAsync(ct),
            "gamedata" => await GameDataAsync(opts, ct),
            "filters" => await FiltersAsync(opts, ct),
            "scout" => await ScoutAsync(opts, ct),
            "caveat" => await CaveatAsync(opts, ct),
            "snapshot" => await SnapshotAsync(opts, ct),
            "backtest" => await BacktestAsync(ct),
            "hold" => await HoldAsync(args.Skip(1).ToArray(), ct),
            "profile" => await ProfileAsync(args.Skip(1).ToArray(), ct),
            "league-end" => await LeagueEndAsync(opts, ct),
            _ => Unknown(args[0]),
        };
    }

    private int Unknown(string c)
    {
        @out.WriteLine($"unknown command: {c}");
        PrintHelp(@out);
        return 2;
    }

    private async Task<int> BackfillAsync(Options o, CancellationToken ct)
    {
        var ingestor = sp.GetRequiredService<CxIngestor>();
        HourId? from = o.Get("from") is { } f ? ParseHour(f) : null;
        var r = await ingestor.RunToHeadAsync(from, normalize: !o.Has("no-normalize"), s => @out.WriteLine(s), ct);
        @out.WriteLine($"{r.End}: fetched={r.Fetched} missing={r.Missing} errors={r.Errors} next={r.NextHour}");
        return r.End == CxRunEnd.TooManyErrors ? 1 : 0;
    }

    private async Task<int> RetryFailedAsync(CancellationToken ct)
    {
        var n = await sp.GetRequiredService<CxIngestor>().RetryFailedAsync(normalize: true, ct);
        @out.WriteLine($"recovered {n} hours");
        return 0;
    }

    private async Task<int> NormalizeAsync(Options o, CancellationToken ct)
    {
        var realm = sp.GetRequiredService<CxOptions>().Realm;
        if (o.Has("reset")) await sp.GetRequiredService<RawHourRepository>().ResetNormalizationAsync(realm, ct);
        var (hours, rows) = await sp.GetRequiredService<CxNormalizer>()
            .NormalizePendingAsync(realm, (h, r) => @out.WriteLine($"normalized {h} hours, {r} rows"), ct);
        @out.WriteLine($"done: {hours} hours, {rows} rows");
        return 0;
    }

    private async Task<int> DeriveAsync(Options o, CancellationToken ct)
    {
        var deriver = sp.GetRequiredService<Ledger.Ingest.Deriver>();
        if (o.Has("lifecycle"))
        {
            var anchors = await sp.GetRequiredService<DerivedRepository>().AnchorIdsAsync(ct);
            if (anchors is null) { @out.WriteLine("anchors not seen yet"); return 1; }
            await deriver.RebuildLifecycleAsync(anchors, ct);
            return 0;
        }
        await deriver.DeriveAllAsync(o.Has("full"), ct);
        return 0;
    }

    private async Task<int> NamesAsync(CancellationToken ct)
    {
        var (mapped, unmapped) = await sp.GetRequiredService<Ledger.Ingest.Ninja.NinjaNameMapper>().SyncAsync(2, ct);
        @out.WriteLine($"mapped {mapped}, unmapped {unmapped} (run `ledger unmapped` for the list)");
        return 0;
    }

    private async Task<int> GameDataAsync(Options o, CancellationToken ct)
    {
        var (bases, items) = await sp.GetRequiredService<Ledger.Ingest.GameData.GameDataSync>().SyncAsync(o.Has("force"), ct);
        @out.WriteLine($"game data: {(bases > 0 ? $"loaded {bases} base items, " : "")}applied to {items} items");
        var ladders = await sp.GetRequiredService<Ledger.Ingest.GameData.ModTierSync>().SyncAsync(o.Has("force"), ct);
        var data = sp.GetRequiredService<Ledger.Ingest.GameData.ModTierStore>().Current;
        @out.WriteLine($"modifier tiers: {(ladders > 0 ? "rebuilt, " : "")}{data.Bases.Count} bases, {data.Ladders.Count} ladders");
        return 0;
    }

    private async Task<int> BacktestAsync(CancellationToken ct)
    {
        var (preds, picks, holds) = await sp.GetRequiredService<Ledger.Ingest.Backtesting.BacktestRunner>().RunAsync(ct);
        @out.WriteLine($"backtest: {preds} predictions, {picks} picks, {holds} hold picks");
        await using var c = await sp.GetRequiredService<Db>().OpenAsync(ct);
        foreach (var (unit, kind, mode, f, t, stats) in await Dapper.SqlMapper.QueryAsync<(string, string, string, short, short, string)>(c,
            "SELECT unit, kind, mode, from_phase, to_phase, stats::text FROM backtest_summary WHERE from_phase = -1 OR (from_phase = 0 AND to_phase IN (1, 2, 3)) ORDER BY unit, kind, mode, from_phase, to_phase"))
            @out.WriteLine($"  {unit,-3} {kind,-8} {mode,-7} {(f < 0 ? "all" : $"{f}->{t}"),-5} {stats}");
        return 0;
    }

    private async Task<int> SnapshotAsync(Options o, CancellationToken ct)
    {
        if (o.Positional.Count != 1) { @out.WriteLine("usage: snapshot <label>"); return 2; }
        var (dir, files) = await sp.GetRequiredService<Snapshots>().TakeAsync(o.Positional[0], sp.GetRequiredService<TimeProvider>().GetUtcNow(), ct);
        foreach (var (t, rows, bytes) in files) @out.WriteLine($"  {t,-24} {rows,10:N0} rows {bytes / 1024.0,10:N0} KiB");
        @out.WriteLine($"snapshot written to {dir}");
        return 0;
    }

    private async Task<int> CaveatAsync(Options o, CancellationToken ct)
    {
        var repo = sp.GetRequiredService<CaveatRepository>();
        var a = o.Positional.ToList();
        var items = (await sp.GetRequiredService<MarketRepository>().ItemsAsync(ct)).Select(i => (i.Id, i.DisplayName)).ToList();
        if (a.Count >= 4 && a[0] == "add")
        {
            if (!Enum.TryParse<Ledger.Core.Analytics.CaveatEffect>(a[2], ignoreCase: true, out var effect)) { @out.WriteLine("effect must be stale, nerf, buff, rework, new, removed or market"); return 2; }
            int? itemId = null;
            string? unique = null;
            if (a[1].StartsWith("unique:", StringComparison.OrdinalIgnoreCase)) unique = a[1][7..].Trim();
            else if (int.TryParse(a[1], out var id)) itemId = id;
            else if (HoldingsParser.Match(a[1], items) is { } m) itemId = m.Id;
            else { @out.WriteLine($"no exchange item matches '{a[1]}' (use unique:Name for uniques)"); return 1; }
            var cid = await repo.AddAsync(itemId, unique, effect, a[3], o.Get("source"), o.Get("url"), o.Get("patch"), o.Get("ru"), ct);
            @out.WriteLine($"caveat {cid} added");
            return 0;
        }
        if (a.Count == 2 && a[0] is "off" or "on" && int.TryParse(a[1], out var cId))
        {
            @out.WriteLine(await repo.SetActiveAsync(cId, a[0] == "on", ct) ? "done" : "no such caveat");
            return 0;
        }
        if (a.Count > 0) { @out.WriteLine("usage: caveat [add <item> <effect> \"<note>\" [--ru ..] [--source ..] [--url ..] [--patch ..] | off <id> | on <id>]"); return 2; }
        var names = items.ToDictionary(i => i.Id, i => i.DisplayName);
        foreach (var (c, active) in await repo.AllAsync(ct))
            @out.WriteLine($"  {c.Id,4} {(active ? "on " : "off")} {c.Effect,-8} {(c.ItemId is { } i ? names.GetValueOrDefault(i, $"#{i}") : "unique " + c.UniqueName)}: {c.Note}");
        return 0;
    }

    private async Task<int> ScoutAsync(Options o, CancellationToken ct)
    {
        var scout = sp.GetRequiredService<Ledger.Ingest.Scout.ScoutSync>();
        var max = int.TryParse(o.Get("max"), out var m) ? m : int.MaxValue;
        var (requests, days) = await scout.SyncAsync(max, s => @out.WriteLine(s), ct);
        var moves = await scout.DeriveAsync(ct);
        @out.WriteLine($"poe2scout: {requests} requests, {days} day rows, {moves} lifecycle moves");
        var (preds, _, _) = await sp.GetRequiredService<Ledger.Ingest.Backtesting.BacktestRunner>().RunAsync(ct);
        @out.WriteLine($"backtest rerun: {preds} predictions");
        return 0;
    }

    private async Task<int> FiltersAsync(Options o, CancellationToken ct)
    {
        var (tag, downloaded) = await sp.GetRequiredService<Ledger.Ingest.GameData.FilterBaseSync>().SyncAsync(o.Has("force"), ct);
        @out.WriteLine(tag is null ? "no filters folder (set Ledger__DataDir or Ledger__FiltersDir)"
            : $"NeverSink filter {tag}: {(downloaded ? "downloaded" : "already current")}");
        return 0;
    }

    /// <summary>hold and profile act on the local user (id 1): the data from before sign-in, and a dev host's user.</summary>
    private const int LocalUser = 1;

    private async Task<int> HoldAsync(string[] a, CancellationToken ct)
    {
        var repo = sp.GetRequiredService<PlayerRepository>();
        var items = (await sp.GetRequiredService<MarketRepository>().ItemsAsync(ct)).Select(i => (i.Id, i.DisplayName)).ToList();
        if (a.Length > 0 && a[0] is "set" or "add")
        {
            var parsed = HoldingsParser.Parse(string.Join(' ', a.Skip(1)), items);
            foreach (var u in parsed.Unknown) @out.WriteLine($"  not recognised: {u}");
            if (parsed.Items.Count == 0) { @out.WriteLine("nothing recognised; nothing changed"); return 1; }
            await repo.SaveHoldingsAsync(LocalUser, parsed.Items.Select(p => (p.ItemId, p.Qty)), replace: a[0] == "set", ct);
        }
        else if (a.Length > 0 && a[0] == "clear") await repo.SaveHoldingsAsync(LocalUser, [], replace: true, ct);
        else if (a.Length > 0) { @out.WriteLine("usage: hold [set|add <text> | clear]"); return 2; }
        var names = items.ToDictionary(i => i.Id, i => i.DisplayName);
        foreach (var h in await repo.HoldingsAsync(LocalUser, ct))
            @out.WriteLine($"  {h.Qty,10:0.##}  {names.GetValueOrDefault(h.ItemId, $"#{h.ItemId}")}   (updated {h.UpdatedAt:yyyy-MM-dd HH:mm}Z)");
        return 0;
    }

    private async Task<int> ProfileAsync(string[] a, CancellationToken ct)
    {
        var repo = sp.GetRequiredService<PlayerRepository>();
        var profile = (await repo.ProfileAsync(LocalUser, ct)).Profile ?? PlayerProfile.Default;
        if (a.Length >= 2 && a[0] == "set")
        {
            var current = System.Text.Json.Nodes.JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(profile, PlayerRepository.Json))!.AsObject();
            var patch = System.Text.Json.Nodes.JsonNode.Parse(string.Join(' ', a.Skip(1)))!.AsObject();
            foreach (var (k, v) in patch) current[k] = v?.DeepClone();
            profile = System.Text.Json.JsonSerializer.Deserialize<PlayerProfile>(current.ToJsonString(), PlayerRepository.Json)!;
            await repo.SaveProfileAsync(LocalUser, profile, ct);
        }
        @out.WriteLine(System.Text.Json.JsonSerializer.Serialize(profile, new System.Text.Json.JsonSerializerOptions(PlayerRepository.Json) { WriteIndented = true }));
        return 0;
    }

    private async Task<int> LeagueEndAsync(Options o, CancellationToken ct)
    {
        if (o.Positional.Count != 2) { @out.WriteLine("usage: league-end <name|id> <yyyy-MM-ddTHH:mm|none>"); return 2; }
        DateTime? end = o.Positional[1] == "none" ? null
            : DateTime.Parse(o.Positional[1], CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal);
        var n = await sp.GetRequiredService<PlayerRepository>().SetLeagueEndAsync(o.Positional[0], end, ct);
        @out.WriteLine($"{n} league(s) updated");
        return n > 0 ? 0 : 1;
    }

    private async Task<int> UnmappedAsync(CancellationToken ct)
    {
        var items = await sp.GetRequiredService<MarketRepository>().ItemsAsync(ct);
        foreach (var g in items.Where(i => !i.Mapped).GroupBy(i => i.Category).OrderBy(g => g.Key))
        {
            @out.WriteLine($"{g.Key} ({g.Count()})");
            foreach (var i in g) @out.WriteLine($"  {i.Path}   first seen {i.FirstSeenHour:yyyy-MM-dd}");
        }
        return 0;
    }

    private async Task<int> StatusAsync(CancellationToken ct)
    {
        var realm = sp.GetRequiredService<CxOptions>().Realm;
        var s = await sp.GetRequiredService<RawHourRepository>().SummaryAsync(realm, ct);
        var head = HourId.FromUtc(DateTime.UtcNow).Previous;
        var expected = head - HourId.First + 1;
        @out.WriteLine($"realm {realm}: ok={s.Ok} missing={s.Missing} error={s.Error} normalized={s.Normalized}");
        @out.WriteLine($"  expected ≈ {expected} hours to {head}; {100.0 * (s.Ok + s.Missing) / expected:F1}% accounted for");
        @out.WriteLine($"  range {s.FirstOk:u} .. {s.LastOk:u}; {s.StoredBytes / 1024.0 / 1024.0:F0} MiB zstd");
        foreach (var l in await sp.GetRequiredService<MarketRepository>().LeaguesAsync(ct))
            if (!l.Private)
                @out.WriteLine($"  league #{l.Id,-3} {l.Name,-28} {l.Kind,-9} hc={l.Hardcore,-5} {l.FirstHour:yyyy-MM-dd HH}..{l.LastHour:yyyy-MM-dd HH}");
        return 0;
    }

    public static HourId ParseHour(string s) =>
        long.TryParse(s, out var unix)
            ? HourId.Floor(unix)
            : HourId.FromUtc(DateTime.Parse(s, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal));
}

public sealed class Options
{
    private readonly Dictionary<string, string?> _values = new(StringComparer.Ordinal);
    public List<string> Positional { get; } = [];

    public static Options Parse(IEnumerable<string> args)
    {
        var o = new Options();
        var list = args.ToList();
        for (var i = 0; i < list.Count; i++)
        {
            if (list[i].StartsWith("--", StringComparison.Ordinal))
            {
                var key = list[i][2..];
                string? value = null;
                if (i + 1 < list.Count && !list[i + 1].StartsWith("--", StringComparison.Ordinal)) value = list[++i];
                o._values[key] = value;
            }
            else o.Positional.Add(list[i]);
        }
        return o;
    }

    public bool Has(string key) => _values.ContainsKey(key);
    public string? Get(string key) => _values.GetValueOrDefault(key);
}
