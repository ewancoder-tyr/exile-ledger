using Ledger.Core;
using Ledger.Data;
using Ledger.Ingest;
using Ledger.Ingest.Cx;
using Ledger.Ingest.Ninja;

namespace Ledger.App;

/// <summary>
/// Hourly tail: walk the CX history to the head, then derive, then sleep until the next hour can be published
/// (H + 1h + grace). Every run starts from the first hour and fetches each hour not stored yet, so after any downtime
/// the missing hours are filled in, and hours that failed before are retried. New leagues and items are discovered from
/// the stream. Every step records its run in sync_state.
/// </summary>
public sealed class CxTailWorker(CxIngestor ingestor, Deriver deriver, Ledger.App.Api.PlayerApi player, Ledger.Ingest.Backtesting.BacktestRunner backtest,
    SyncStateRepository sync, CxOptions options, TimeProvider time, ILogger<CxTailWorker> log)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        // After a restart derive once even without new hours: the previous process may have stopped between fetch and derive.
        var mustDerive = true;
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var r = await sync.RunAsync("cx",
                    () => ingestor.RunToHeadAsync(null, normalize: true, s => log.LogInformation("source={Source}: {Progress}", "cx", s), ct),
                    r => $"{r.Fetched} fetched, {r.Missing} missing, {r.Errors} errors", ct);
                log.LogInformation("source={Source}: tail run {End}: fetched={Fetched} missing={Missing} errors={Errors}; next {Next}",
                    "cx", r.End, r.Fetched, r.Missing, r.Errors, r.NextHour);
                if (r.Fetched > 0 || mustDerive)
                {
                    await sync.RunAsync("derive", async () => { await deriver.DeriveAllAsync(full: false, ct); return 0; }, _ => null, ct);
                    mustDerive = false;
                    await Step("advice", async () => await player.RecordAdviceAsync(ct), n => $"{n} picks", ct);
                    // Past leagues barely change, so the backtest is rerun once a day (a few seconds).
                    var last = (await sync.GetAsync("backtest", ct))?.LastSuccess;
                    if (last is null || time.GetUtcNow().UtcDateTime - last.Value > TimeSpan.FromHours(24) || await backtest.MissingUnitAsync(ct))
                        await Step("backtest", async () => { await backtest.RunAsync(ct); return 0; }, _ => null, ct);
                }

                var now = time.GetUtcNow();
                var next = r.NextHour.CompletesAt + options.PublishGrace;
                var wait = next - now;
                if (r.End == CxRunEnd.TooManyErrors || wait < TimeSpan.FromMinutes(1)) wait = TimeSpan.FromMinutes(5);
                if (wait > TimeSpan.FromHours(1)) wait = TimeSpan.FromHours(1);
                await Task.Delay(wait, time, ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex)
            {
                log.LogError(ex, "source={Source}: tail iteration failed", "cx");
                await Task.Delay(TimeSpan.FromMinutes(5), time, ct);
            }
        }
    }

    /// <summary>A step whose failure is logged and recorded but does not stop the tail.</summary>
    private async Task Step<T>(string source, Func<Task<T>> body, Func<T, string?> detail, CancellationToken ct)
    {
        try { await sync.RunAsync(source, body, detail, ct); }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            log.LogWarning(ex, "source={Source}: failed", source);
        }
    }
}

/// <summary>Hourly poe.ninja pull (exchange and unique snapshots, item names), plus game data and filter bases, which
/// download at most once a day. poe.ninja keeps no history, so hours missed while down stay missing there; poe2scout
/// fills those days (ScoutWorker).</summary>
public sealed class NinjaWorker(NinjaNameMapper mapper, Ledger.Ingest.GameData.GameDataSync gameData, Ledger.Ingest.GameData.ModTierSync modTiers, Ledger.Ingest.GameData.FilterBaseSync filters,
    SyncStateRepository sync, TimeProvider time, ILogger<NinjaWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        await Task.Delay(TimeSpan.FromMinutes(1), time, ct);
        while (!ct.IsCancellationRequested)
        {
            await Step("ninja", () => mapper.SyncAsync(2, ct), r => $"{r.mapped} names mapped, {r.unmapped} unmapped", ct);
            // Game data: downloaded at most once a day; applied every hour so new items get names and groups.
            await Step("gamedata", async () => { await gameData.SyncAsync(false, ct); return 0; }, _ => null, ct);
            // Modifier tier ladders for the price check: at most once a day.
            await Step("modtiers", () => modTiers.SyncAsync(false, ct), n => n > 0 ? $"{n} ladders" : null, ct);
            // Base loot filter: release checked at most once a day.
            await Step("filters", async () => { await filters.SyncAsync(false, ct); return 0; }, _ => null, ct);
            await Task.Delay(TimeSpan.FromHours(1), time, ct);
        }
    }

    private async Task Step<T>(string source, Func<Task<T>> body, Func<T, string?> detail, CancellationToken ct)
    {
        try { await sync.RunAsync(source, body, detail, ct); }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            log.LogWarning(ex, "source={Source}: sync failed", source);
        }
    }
}

/// <summary>
/// poe2scout unique prices by day, for live and ended leagues. Checks every hour and syncs when the last successful
/// sync is older than <see cref="Every"/> (so a restart after downtime syncs right away). Each sync fetches only the days
/// each item is missing, then rebuilds the unique lifecycle tables.
/// </summary>
public sealed class ScoutWorker(Ledger.Ingest.Scout.ScoutSync scout, SyncStateRepository sync, TimeProvider time, ILogger<ScoutWorker> log) : BackgroundService
{
    public static readonly TimeSpan Every = TimeSpan.FromHours(20);

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        await Task.Delay(TimeSpan.FromMinutes(3), time, ct);
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var last = (await sync.GetAsync("poe2scout", ct))?.LastSuccess;
                if (last is null || time.GetUtcNow().UtcDateTime - last.Value >= Every)
                {
                    await sync.RunAsync("poe2scout", async () =>
                    {
                        var (requests, days) = await scout.SyncAsync(progress: s => log.LogInformation("source={Source}: {Progress}", "poe2scout", s), ct: ct);
                        var moves = await scout.DeriveAsync(ct);
                        return (requests, days, moves);
                    }, r => $"{r.requests} requests, {r.days} day rows, {r.moves} lifecycle moves", ct);
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                log.LogWarning(ex, "source={Source}: sync failed", "poe2scout");
            }
            await Task.Delay(TimeSpan.FromHours(1), time, ct);
        }
    }
}
