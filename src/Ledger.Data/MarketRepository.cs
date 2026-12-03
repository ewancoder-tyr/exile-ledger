using Dapper;
using Ledger.Core;
using Npgsql;
using NpgsqlTypes;

namespace Ledger.Data;

public sealed record LeagueRow(
    int Id, string Realm, string Name, bool Hardcore, bool Private, string Kind,
    DateTime FirstSeen, DateTime? FirstHour, DateTime? LastHour, DateTime? StartUtc, string StartSource, string? Notes, DateTime? EndUtc = null)
{
    /// <summary>League start used for league age: manual override, else first hour with volume.</summary>
    public DateTime? Start => StartUtc ?? FirstHour;
}

public sealed record ItemRow(int Id, string Path, string? Name, string Category, DateTime FirstSeenHour, bool Mapped, string? NinjaId, string? ImageUrl)
{
    public string DisplayName => Name ?? Anchors.NameOf(new ItemPath(Path)) ?? new ItemPath(Path).Humanized;
}

/// <summary>Writes normalized market hours and keeps the league and item catalogs.</summary>
public sealed class MarketRepository(Db db)
{
    private readonly Dictionary<(string realm, string name), int> _leagues = new();
    private readonly Dictionary<string, int> _items = new(StringComparer.Ordinal);
    private readonly SemaphoreSlim _lock = new(1, 1);

    public async Task<IReadOnlyList<LeagueRow>> LeaguesAsync(CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<LeagueRow>(new CommandDefinition(
            "SELECT id, realm, name, hardcore, private, kind, first_seen, first_hour, last_hour, start_utc, start_source, notes, end_utc FROM league ORDER BY id",
            cancellationToken: ct))).AsList();
    }

    public async Task<IReadOnlyList<ItemRow>> ItemsAsync(CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<ItemRow>(new CommandDefinition(
            "SELECT id, path, name, category, first_seen_hour, mapped, ninja_id, image_url FROM item ORDER BY id", cancellationToken: ct))).AsList();
    }

    private async Task LoadCatalogAsync(NpgsqlConnection c, CancellationToken ct)
    {
        if (_items.Count > 0) return;
        foreach (var l in await c.QueryAsync<(int id, string realm, string name)>("SELECT id, realm, name FROM league"))
            _leagues[(l.realm, l.name)] = l.id;
        foreach (var i in await c.QueryAsync<(int id, string path)>("SELECT id, path FROM item"))
            _items[i.path] = i.id;
    }

    private async Task<int> LeagueIdAsync(NpgsqlConnection c, NpgsqlTransaction tx, string realm, string name, HourId hour)
    {
        if (_leagues.TryGetValue((realm, name), out var id)) return id;
        var kind = LeagueNames.Classify(name) switch
        {
            LeagueKind.Private => "private",
            LeagueKind.Standard => "standard",
            _ => "challenge",
        };
        id = await c.ExecuteScalarAsync<int>("""
            INSERT INTO league (realm, name, hardcore, private, kind, first_seen)
            VALUES (@realm, @name, @hardcore, @private, @kind, @hour)
            ON CONFLICT (realm, name) DO UPDATE SET first_seen = least(league.first_seen, excluded.first_seen)
            RETURNING id
            """, new { realm, name, hardcore = LeagueNames.IsHardcore(name), @private = LeagueNames.IsPrivate(name), kind, hour = hour.Utc }, tx);
        _leagues[(realm, name)] = id;
        return id;
    }

    private async Task<int> ItemIdAsync(NpgsqlConnection c, NpgsqlTransaction tx, ItemPath path, HourId hour)
    {
        if (_items.TryGetValue(path.Value, out var id)) return id;
        id = await c.ExecuteScalarAsync<int>("""
            INSERT INTO item (path, name, category, first_seen_hour, mapped)
            VALUES (@path, @name, @category, @hour, @mapped)
            ON CONFLICT (path) DO UPDATE SET first_seen_hour = least(item.first_seen_hour, excluded.first_seen_hour)
            RETURNING id
            """, new { path = path.Value, name = Anchors.NameOf(path), category = path.Category, hour = hour.Utc, mapped = Anchors.NameOf(path) is not null }, tx);
        _items[path.Value] = id;
        return id;
    }

    /// <summary>
    /// Replaces all market rows of one hour (idempotent) and updates league activity bounds.
    /// Returns the number of rows written and the number of duplicate keys dropped.
    /// </summary>
    public async Task<(int written, int duplicates)> WriteHourAsync(string realm, HourId hour, IReadOnlyList<MarketHour> rows, CancellationToken ct = default)
    {
        await _lock.WaitAsync(ct);
        try
        {
            await using var c = await db.OpenAsync(ct);
            await LoadCatalogAsync(c, ct);
            await using var tx = await c.BeginTransactionAsync(ct);

            var keyed = new Dictionary<(int, int, int), (MarketHour row, int league, int item, int quote)>();
            var duplicates = 0;
            foreach (var r in rows)
            {
                var league = await LeagueIdAsync(c, tx, realm, r.League, hour);
                var item = await ItemIdAsync(c, tx, r.Item, hour);
                var quote = await ItemIdAsync(c, tx, r.Quote, hour);
                if (!keyed.TryAdd((league, item, quote), (r, league, item, quote))) duplicates++;
            }

            await c.ExecuteAsync("DELETE FROM market_hour WHERE hour = @hour AND league_id IN (SELECT id FROM league WHERE realm = @realm)",
                new { hour = hour.Utc, realm }, tx);

            await using (var w = await c.BeginBinaryImportAsync("""
                COPY market_hour (hour, league_id, item_id, quote_id, vol_item, vol_quote,
                  stock_item_lo, stock_item_hi, stock_quote_lo, stock_quote_hi, lo_item, lo_quote, hi_item, hi_quote)
                FROM STDIN (FORMAT BINARY)
                """, ct))
            {
                foreach (var (r, league, item, quote) in keyed.Values)
                {
                    await w.StartRowAsync(ct);
                    await w.WriteAsync(hour.Utc, NpgsqlDbType.TimestampTz, ct);
                    await w.WriteAsync(league, NpgsqlDbType.Integer, ct);
                    await w.WriteAsync(item, NpgsqlDbType.Integer, ct);
                    await w.WriteAsync(quote, NpgsqlDbType.Integer, ct);
                    foreach (var v in new[] { r.VolItem, r.VolQuote, r.StockItemLo, r.StockItemHi, r.StockQuoteLo, r.StockQuoteHi, r.LoItem, r.LoQuote, r.HiItem, r.HiQuote })
                        await w.WriteAsync(v, NpgsqlDbType.Bigint, ct);
                }
                await w.CompleteAsync(ct);
            }

            var active = keyed.Values.Where(v => v.row.VolItem > 0).Select(v => v.league).Distinct().ToArray();
            await c.ExecuteAsync("""
                UPDATE league SET first_hour = least(first_hour, @hour), last_hour = greatest(last_hour, @hour)
                WHERE id = ANY(@active)
                """, new { hour = hour.Utc, active }, tx);
            // least/greatest ignore NULLs in Postgres, so the first update sets both bounds.

            await c.ExecuteAsync("""
                UPDATE raw_hour SET normalized_at = now(), market_count = @n WHERE realm = @realm AND hour = @hour
                """, new { realm, hour = hour.Utc, n = keyed.Count }, tx);

            await tx.CommitAsync(ct);
            return (keyed.Count, duplicates);
        }
        catch
        {
            _leagues.Clear();
            _items.Clear();
            throw;
        }
        finally
        {
            _lock.Release();
        }
    }
}
