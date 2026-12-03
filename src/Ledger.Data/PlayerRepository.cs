using System.Text.Json;
using System.Text.Json.Serialization;
using Dapper;
using Ledger.Core;

namespace Ledger.Data;

public sealed record HoldingRow(int ItemId, double Qty, DateTime UpdatedAt);

/// <summary>Each user's profile and holdings (entered by hand: there is no official PoE2 stash API).</summary>
public sealed class PlayerRepository(Db db)
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    /// <returns>The saved profile, or null when the user has none yet.</returns>
    public async Task<(PlayerProfile? Profile, DateTime? UpdatedAt)> ProfileAsync(int user, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        var row = (await c.QueryAsync<(string doc, DateTime updated)>(new CommandDefinition(
            "SELECT doc::text, updated_at FROM profile WHERE user_id = @user", new { user }, cancellationToken: ct))).ToList();
        if (row.Count == 0) return (null, null);
        var p = JsonSerializer.Deserialize<PlayerProfile>(row[0].doc, Json) ?? PlayerProfile.Default;
        // Documents written by older versions may lack newer lists.
        return (p with { Milestones = p.Milestones ?? PlayerProfile.Default.Milestones }, row[0].updated);
    }

    public async Task SaveProfileAsync(int user, PlayerProfile profile, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("""
            INSERT INTO profile (user_id, doc, updated_at) VALUES (@user, @doc::jsonb, now())
            ON CONFLICT (user_id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at
            """, new { user, doc = JsonSerializer.Serialize(profile, Json) }, cancellationToken: ct));
    }

    public async Task<IReadOnlyList<HoldingRow>> HoldingsAsync(int user, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<HoldingRow>(new CommandDefinition(
            "SELECT item_id, qty, updated_at FROM holding WHERE user_id = @user AND qty > 0 ORDER BY item_id", new { user }, cancellationToken: ct))).AsList();
    }

    /// <param name="replace">True: the given list is everything held (others are cleared). False: only these change.</param>
    public async Task SaveHoldingsAsync(int user, IEnumerable<(int ItemId, double Qty)> items, bool replace, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        if (replace) await c.ExecuteAsync("DELETE FROM holding WHERE user_id = @user", new { user }, tx);
        foreach (var (id, qty) in items)
            await c.ExecuteAsync("""
                INSERT INTO holding (user_id, item_id, qty, updated_at) VALUES (@user, @id, @qty, now())
                ON CONFLICT (user_id, item_id) DO UPDATE SET qty = excluded.qty, updated_at = excluded.updated_at
                """, new { user, id, qty }, tx);
        await c.ExecuteAsync("DELETE FROM holding WHERE user_id = @user AND qty = 0", new { user }, tx);
        await tx.CommitAsync(ct);
    }

    public async Task<int> SetLeagueEndAsync(string nameOrId, DateTime? endUtc, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteAsync(new CommandDefinition(
            "UPDATE league SET end_utc = @endUtc WHERE name = @nameOrId OR id::text = @nameOrId",
            new { nameOrId, endUtc }, cancellationToken: ct));
    }
}
