using Dapper;
using Ledger.Core;

namespace Ledger.Data;

public enum RawStatus { Ok, Missing, Error }

public sealed record RawHourRow(
    string Realm, DateTime Hour, string Status, DateTime FetchedAt, int? HttpStatus,
    byte[]? Sha256, int? Bytes, int? StoredBytes, string? FilePath, int Attempts, string? Error,
    DateTime? NormalizedAt, int? MarketCount)
{
    public HourId HourId => HourId.FromUtc(Hour);
}

public sealed record RawSummary(long Ok, long Missing, long Error, long Normalized, DateTime? FirstOk, DateTime? LastOk, long StoredBytes);

public sealed class RawHourRepository(Db db)
{
    public async Task<HashSet<long>> OkHoursAsync(string realm, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        var hours = await c.QueryAsync<DateTime>(new CommandDefinition(
            "SELECT hour FROM raw_hour WHERE realm = @realm AND status = 'ok'", new { realm }, cancellationToken: ct));
        return hours.Select(h => HourId.FromUtc(h).UnixSeconds).ToHashSet();
    }

    public async Task<RawHourRow?> GetAsync(string realm, HourId hour, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.QuerySingleOrDefaultAsync<RawHourRow>(new CommandDefinition(
            "SELECT * FROM raw_hour WHERE realm = @realm AND hour = @hour", new { realm, hour = hour.Utc }, cancellationToken: ct));
    }

    public async Task<HourId?> LastOkAsync(string realm, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        var h = await c.ExecuteScalarAsync<DateTime?>(new CommandDefinition(
            "SELECT max(hour) FROM raw_hour WHERE realm = @realm AND status = 'ok'", new { realm }, cancellationToken: ct));
        return h is null ? null : HourId.FromUtc(h.Value);
    }

    public async Task RecordOkAsync(string realm, HourId hour, int httpStatus, StoredRaw stored, DateTime fetchedAt, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("""
            INSERT INTO raw_hour (realm, hour, status, fetched_at, http_status, sha256, bytes, stored_bytes, file_path, attempts, error)
            VALUES (@realm, @hour, 'ok', @fetchedAt, @httpStatus, @sha, @bytes, @storedBytes, @path, 1, NULL)
            ON CONFLICT (realm, hour) DO UPDATE SET
              status = 'ok', fetched_at = excluded.fetched_at, http_status = excluded.http_status,
              sha256 = excluded.sha256, bytes = excluded.bytes, stored_bytes = excluded.stored_bytes,
              file_path = excluded.file_path, attempts = raw_hour.attempts + 1, error = NULL
            """,
            new { realm, hour = hour.Utc, fetchedAt, httpStatus, sha = stored.Sha256, bytes = stored.Bytes, storedBytes = stored.StoredBytes, path = stored.RelativePath },
            cancellationToken: ct));
    }

    public async Task RecordFailureAsync(string realm, HourId hour, RawStatus status, int? httpStatus, string error, DateTime fetchedAt, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("""
            INSERT INTO raw_hour (realm, hour, status, fetched_at, http_status, attempts, error)
            VALUES (@realm, @hour, @status, @fetchedAt, @httpStatus, 1, @error)
            ON CONFLICT (realm, hour) DO UPDATE SET
              status = excluded.status, fetched_at = excluded.fetched_at, http_status = excluded.http_status,
              attempts = raw_hour.attempts + 1, error = excluded.error
            WHERE raw_hour.status <> 'ok'
            """,
            new { realm, hour = hour.Utc, status = status.ToString().ToLowerInvariant(), fetchedAt, httpStatus, error },
            cancellationToken: ct));
    }

    public async Task<IReadOnlyList<RawHourRow>> FailedAsync(string realm, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<RawHourRow>(new CommandDefinition(
            "SELECT * FROM raw_hour WHERE realm = @realm AND status <> 'ok' ORDER BY hour", new { realm }, cancellationToken: ct))).AsList();
    }

    public async Task<IReadOnlyList<RawHourRow>> PendingNormalizationAsync(string realm, int limit, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<RawHourRow>(new CommandDefinition("""
            SELECT * FROM raw_hour WHERE realm = @realm AND status = 'ok' AND normalized_at IS NULL
            ORDER BY hour LIMIT @limit
            """, new { realm, limit }, cancellationToken: ct))).AsList();
    }

    public async Task ResetNormalizationAsync(string realm, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition(
            "UPDATE raw_hour SET normalized_at = NULL, market_count = NULL WHERE realm = @realm", new { realm }, cancellationToken: ct));
    }

    public async Task<RawSummary> SummaryAsync(string realm, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.QuerySingleAsync<RawSummary>(new CommandDefinition("""
            SELECT count(*) FILTER (WHERE status = 'ok')      AS ok,
                   count(*) FILTER (WHERE status = 'missing') AS missing,
                   count(*) FILTER (WHERE status = 'error')   AS error,
                   count(*) FILTER (WHERE normalized_at IS NOT NULL) AS normalized,
                   min(hour) FILTER (WHERE status = 'ok') AS first_ok,
                   max(hour) FILTER (WHERE status = 'ok') AS last_ok,
                   coalesce(sum(stored_bytes), 0)::bigint AS stored_bytes
            FROM raw_hour WHERE realm = @realm
            """, new { realm }, cancellationToken: ct));
    }
}
