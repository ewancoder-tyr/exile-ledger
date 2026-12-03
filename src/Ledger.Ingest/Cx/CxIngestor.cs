using System.Diagnostics;
using System.Diagnostics.Metrics;
using Dapper;
using Ledger.Core;
using Ledger.Data;
using Microsoft.Extensions.Logging;

namespace Ledger.Ingest.Cx;

public sealed class CxOptions
{
    public string Realm { get; set; } = "poe2";
    /// <summary>Minimum spacing between request starts (polite single-connection pacing).</summary>
    public TimeSpan RequestInterval { get; set; } = TimeSpan.FromSeconds(1);
    /// <summary>Do not request hour H before H + 1h + this grace.</summary>
    public TimeSpan PublishGrace { get; set; } = TimeSpan.FromMinutes(5);
    /// <summary>A 404 older than H + 1h + this is recorded as missing (and logged loudly).</summary>
    public TimeSpan MissingAfter { get; set; } = TimeSpan.FromHours(1);
    public int MaxConsecutiveErrors { get; set; } = 20;
}

public enum CxRunEnd { ReachedHead, Cancelled, TooManyErrors, Locked }

public sealed record CxRunResult(CxRunEnd End, int Fetched, int Missing, int Errors, HourId NextHour);

/// <summary>
/// Walks the CX history from a start hour to the head: fetch, store raw bytes, record, normalize.
/// Resumable and idempotent: stored hours are never fetched again.
/// </summary>
public sealed class CxIngestor(
    CxClient client, RawStore store, RawHourRepository rawHours, CxNormalizer normalizer,
    CxOptions options, Db db, TimeProvider time, ILogger<CxIngestor> log)
{
    public static readonly Meter Meter = new("Ledger.Ingest");
    private static readonly Counter<long> Fetched = Meter.CreateCounter<long>("ledger_cx_hours_fetched");
    private static readonly Counter<long> Failed = Meter.CreateCounter<long>("ledger_cx_hours_failed");

    private long _lastRequestTicks;
    private long _lastStoredHour;
    private ObservableGauge<double>? _lagGauge;

    /// <summary>Registers the ingest-lag gauge: seconds between now and the end of the newest stored hour.</summary>
    public void RegisterMetrics() => _lagGauge ??= Meter.CreateObservableGauge("ledger_cx_ingest_lag_seconds", () =>
        Interlocked.Read(ref _lastStoredHour) == 0 ? double.NaN
            : (time.GetUtcNow() - new HourId(Interlocked.Read(ref _lastStoredHour)).CompletesAt).TotalSeconds);

    /// <summary>
    /// Runs to the head while holding a Postgres advisory lock per realm, so the CLI backfill and the host's
    /// tail worker never fetch concurrently. Returns <see cref="CxRunEnd.Locked"/> if another process holds it.
    /// </summary>
    public async Task<CxRunResult> RunToHeadAsync(HourId? from, bool normalize, Action<string>? progress = null, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        var key = $"cx-ingest:{options.Realm}";
        if (!await c.ExecuteScalarAsync<bool>("SELECT pg_try_advisory_lock(hashtext(@key))", new { key }))
        {
            log.LogInformation("source={Source}: another process is ingesting realm {Realm}; skipping", "cx", options.Realm);
            return new CxRunResult(CxRunEnd.Locked, 0, 0, 0, from ?? HourId.First);
        }
        try
        {
            return await RunLockedAsync(from, normalize, progress, ct);
        }
        finally
        {
            await c.ExecuteAsync("SELECT pg_advisory_unlock(hashtext(@key))", new { key });
        }
    }

    private async Task<CxRunResult> RunLockedAsync(HourId? from, bool normalize, Action<string>? progress, CancellationToken ct)
    {
        var realm = options.Realm;
        var ok = await rawHours.OkHoursAsync(realm, ct);
        var hour = from ?? HourId.First;
        int fetched = 0, missing = 0, errors = 0, consecutiveErrors = 0;
        var sw = Stopwatch.StartNew();

        while (!ct.IsCancellationRequested)
        {
            if (ok.Contains(hour.UnixSeconds)) { hour = hour.Next; continue; }

            var now = time.GetUtcNow();
            if (hour.CompletesAt + options.PublishGrace > now)
                return new CxRunResult(CxRunEnd.ReachedHead, fetched, missing, errors, hour);

            await PaceAsync(ct);
            CxFetchResult result;
            try
            {
                result = await client.GetHourAsync(realm, hour, ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                result = new CxFetchResult(CxFetchKind.Error, 0, [], ex.GetType().Name + ": " + ex.Message);
            }

            var fetchedAt = time.GetUtcNow().UtcDateTime;
            switch (result.Kind)
            {
                case CxFetchKind.Ok:
                    var digest = CxParser.Parse(result.Body);
                    if (digest.NextChangeId != hour.Next.UnixSeconds)
                        log.LogWarning("source={Source} hour={Hour}: next_change_id {Next} != hour + 3600", "cx", hour.UnixSeconds, digest.NextChangeId);
                    var stored = store.Write(realm, hour, result.Body);
                    await rawHours.RecordOkAsync(realm, hour, result.HttpStatus, stored, fetchedAt, ct);
                    ok.Add(hour.UnixSeconds);
                    Interlocked.Exchange(ref _lastStoredHour, Math.Max(Interlocked.Read(ref _lastStoredHour), hour.UnixSeconds));
                    fetched++;
                    consecutiveErrors = 0;
                    Fetched.Add(1);
                    if (normalize)
                    {
                        try { await normalizer.NormalizeBodyAsync(realm, hour, result.Body, ct); }
                        catch (Exception ex) when (ex is not OperationCanceledException)
                        {
                            // The raw file is safe; `ledger normalize` picks the hour up again.
                            log.LogError(ex, "source={Source} hour={Hour}: normalization failed", "cx", hour.UnixSeconds);
                        }
                    }
                    break;

                case CxFetchKind.Head:
                    if (now < hour.CompletesAt + options.MissingAfter)
                    {
                        log.LogInformation("source={Source} hour={Hour}: not published yet (404), head reached", "cx", hour.UnixSeconds);
                        return new CxRunResult(CxRunEnd.ReachedHead, fetched, missing, errors, hour);
                    }
                    log.LogError("source={Source} hour={Hour}: 404 long after the hour closed; recording as missing. Body: {Body}",
                        "cx", hour.UnixSeconds, Truncate(result.Body));
                    await rawHours.RecordFailureAsync(realm, hour, RawStatus.Missing, result.HttpStatus, "404: " + Truncate(result.Body), fetchedAt, ct);
                    missing++;
                    Failed.Add(1, new KeyValuePair<string, object?>("kind", "missing"));
                    break;

                default:
                    log.LogError("source={Source} hour={Hour}: fetch failed: {Error}", "cx", hour.UnixSeconds, result.Error);
                    await rawHours.RecordFailureAsync(realm, hour, RawStatus.Error, result.HttpStatus == 0 ? null : result.HttpStatus, result.Error ?? "error", fetchedAt, ct);
                    errors++;
                    Failed.Add(1, new KeyValuePair<string, object?>("kind", "error"));
                    if (++consecutiveErrors >= options.MaxConsecutiveErrors)
                        return new CxRunResult(CxRunEnd.TooManyErrors, fetched, missing, errors, hour);
                    await Task.Delay(TimeSpan.FromSeconds(Math.Min(300, 5 * Math.Pow(2, consecutiveErrors - 1))), time, ct);
                    break;
            }

            if ((fetched + missing + errors) % 100 == 0)
                progress?.Invoke($"{hour.Utc:yyyy-MM-dd HH}:00Z  fetched={fetched} missing={missing} errors={errors}  " +
                                 $"rate={fetched / Math.Max(1, sw.Elapsed.TotalSeconds):F2}/s");
            hour = hour.Next;
        }

        return new CxRunResult(CxRunEnd.Cancelled, fetched, missing, errors, hour);
    }

    /// <summary>Re-fetches hours recorded as missing or error.</summary>
    public async Task<int> RetryFailedAsync(bool normalize, CancellationToken ct = default)
    {
        var failed = await rawHours.FailedAsync(options.Realm, ct);
        var recovered = 0;
        foreach (var f in failed)
        {
            var before = (await rawHours.OkHoursAsync(options.Realm, ct)).Count;
            await RunSingleAsync(f.HourId, normalize, ct);
            if ((await rawHours.OkHoursAsync(options.Realm, ct)).Count > before) recovered++;
        }
        return recovered;
    }

    private async Task RunSingleAsync(HourId hour, bool normalize, CancellationToken ct)
    {
        await PaceAsync(ct);
        var result = await client.GetHourAsync(options.Realm, hour, ct);
        var fetchedAt = time.GetUtcNow().UtcDateTime;
        if (result.Kind == CxFetchKind.Ok)
        {
            var stored = store.Write(options.Realm, hour, result.Body);
            await rawHours.RecordOkAsync(options.Realm, hour, result.HttpStatus, stored, fetchedAt, ct);
            if (normalize) await normalizer.NormalizeBodyAsync(options.Realm, hour, result.Body, ct);
        }
        else
        {
            await rawHours.RecordFailureAsync(options.Realm, hour,
                result.Kind == CxFetchKind.Head ? RawStatus.Missing : RawStatus.Error, result.HttpStatus,
                result.Error ?? Truncate(result.Body), fetchedAt, ct);
        }
    }

    private async Task PaceAsync(CancellationToken ct)
    {
        var elapsed = time.GetElapsedTime(_lastRequestTicks);
        if (_lastRequestTicks != 0 && elapsed < options.RequestInterval)
            await Task.Delay(options.RequestInterval - elapsed, time, ct);
        _lastRequestTicks = time.GetTimestamp();
    }

    private static string Truncate(byte[] body) =>
        System.Text.Encoding.UTF8.GetString(body, 0, Math.Min(body.Length, 200));
}
