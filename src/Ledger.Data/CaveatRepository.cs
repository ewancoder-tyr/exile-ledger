using Dapper;
using Ledger.Core.Analytics;

namespace Ledger.Data;

/// <summary>Patch-note caveats (item_caveat), entered by hand with `ledger caveat`.</summary>
public sealed class CaveatRepository(Db db)
{
    private sealed record Row(int Id, int? ItemId, string? UniqueName, string Effect, string Note, string? Source, string? Url, string? Patch, bool Active, string? NoteRu);

    private static PatchCaveat Map(Row r) =>
        new(r.Id, r.ItemId, r.UniqueName, Enum.Parse<CaveatEffect>(r.Effect, ignoreCase: true), r.Note, r.Source, r.Url, r.Patch, r.NoteRu);

    public async Task<IReadOnlyList<PatchCaveat>> ActiveAsync(CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<Row>(new CommandDefinition("""
            SELECT id, item_id AS ItemId, unique_name AS UniqueName, effect, note, source, url, patch, active, note_ru AS NoteRu
            FROM item_caveat WHERE active ORDER BY id
            """, cancellationToken: ct))).Select(Map).ToList();
    }

    public async Task<IReadOnlyList<(PatchCaveat Caveat, bool Active)>> AllAsync(CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<Row>(new CommandDefinition("""
            SELECT id, item_id AS ItemId, unique_name AS UniqueName, effect, note, source, url, patch, active, note_ru AS NoteRu FROM item_caveat ORDER BY id
            """, cancellationToken: ct))).Select(r => (Map(r), r.Active)).ToList();
    }

    public async Task<int> AddAsync(int? itemId, string? uniqueName, CaveatEffect effect, string note, string? source, string? url, string? patch, string? noteRu = null, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<int>(new CommandDefinition("""
            INSERT INTO item_caveat (item_id, unique_name, effect, note, note_ru, source, url, patch)
            VALUES (@itemId, @uniqueName, @effect, @note, @noteRu, @source, @url, @patch) RETURNING id
            """, new { itemId, uniqueName, effect = effect.ToString().ToLowerInvariant(), note, noteRu, source, url, patch }, cancellationToken: ct));
    }

    public async Task<bool> SetActiveAsync(int id, bool active, CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteAsync(new CommandDefinition("UPDATE item_caveat SET active = @active WHERE id = @id", new { id, active }, cancellationToken: ct)) > 0;
    }
}
