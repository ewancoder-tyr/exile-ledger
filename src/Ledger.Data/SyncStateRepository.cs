using Dapper;

namespace Ledger.Data;

/// <summary>One background source's last runs (sync_state).</summary>
public sealed record SyncState(string Source, DateTime? LastAttempt, DateTime? LastSuccess, DateTime? LastErrorAt, string? LastError, string? Detail);

/// <summary>Records every background run, so a restart knows what is due and the dashboard can show freshness.</summary>
public sealed class SyncStateRepository(Db db, TimeProvider time)
{
    public async Task<IReadOnlyList<SyncState>> AllAsync(CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<SyncState>(new CommandDefinition("""
            SELECT source, last_attempt AS LastAttempt, last_success AS LastSuccess, last_error_at AS LastErrorAt, last_error AS LastError, detail
            FROM sync_state ORDER BY source
            """, cancellationToken: ct))).ToList();
    }

    public async Task<SyncState?> GetAsync(string source, CancellationToken ct = default) =>
        (await AllAsync(ct)).FirstOrDefault(s => s.Source == source);

    /// <summary>Runs <paramref name="body"/> as one attempt of <paramref name="source"/>: success stores its detail,
    /// an exception is stored and rethrown (cancellation is not a failure).</summary>
    public async Task<T> RunAsync<T>(string source, Func<Task<T>> body, Func<T, string?> detail, CancellationToken ct = default)
    {
        await UpsertAsync(source, "last_attempt = @now", new { }, ct);
        try
        {
            var r = await body();
            await UpsertAsync(source, "last_success = @now, detail = @detail", new { detail = detail(r) }, ct);
            return r;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            var msg = ex.GetType().Name + ": " + ex.Message;
            await UpsertAsync(source, "last_error_at = @now, last_error = @msg", new { msg = msg.Length > 500 ? msg[..500] : msg }, CancellationToken.None);
            throw;
        }
    }

    private async Task UpsertAsync(string source, string set, object extra, CancellationToken ct)
    {
        var p = new DynamicParameters(extra);
        p.Add("source", source);
        p.Add("now", time.GetUtcNow().UtcDateTime);
        var cols = set.Split(',').Select(s => s.Split('=')[0].Trim()).ToList();
        var vals = set.Split(',').Select(s => s.Split('=')[1].Trim()).ToList();
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition(
            $"INSERT INTO sync_state (source, {string.Join(", ", cols)}) VALUES (@source, {string.Join(", ", vals)}) " +
            $"ON CONFLICT (source) DO UPDATE SET {string.Join(", ", cols.Select(col => $"{col} = excluded.{col}"))}",
            p, cancellationToken: ct));
    }
}
