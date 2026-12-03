using System.Text.Json.Nodes;
using Dapper;
using Ledger.Core;
using Ledger.Data;
using Microsoft.Extensions.Logging;
using ZstdSharp;

namespace Ledger.Ingest.GameData;

/// <summary>
/// Static game data from the community export of the game's data files (RePoE fork, PoE2 build):
/// <c>base_items.json</c> maps every metadata path to its in-game name, item class, drop level and tags. It gives
/// every CX item its real name and a useful group, and gives loot advice its drop levels. Downloaded at most once a
/// day; the raw file is kept under <c>&lt;DataDir&gt;/gamedata/&lt;date&gt;/</c>.
/// </summary>
public sealed class GameDataSync(IHttpClientFactory factory, Db db, RawStore raw, TimeProvider time, ILogger<GameDataSync> log)
{
    public const string HttpClientName = "gamedata";
    public static readonly Uri DefaultBase = new("https://repoe-fork.github.io/poe2/");

    public sealed record Base(string Path, string Name, string ItemClass, int DropLevel, string[] Tags);

    /// <summary>Downloads base_items.json if today's copy is missing, loads game_base, then applies it to items.</summary>
    public async Task<(int bases, int items)> SyncAsync(bool force = false, CancellationToken ct = default)
    {
        var day = time.GetUtcNow().UtcDateTime.ToString("yyyy-MM-dd");
        var rel = Path.Combine("gamedata", day, "base_items.json.zst");
        var full = raw.FullPath(rel);
        int loaded = 0;
        await using (var c = await db.OpenAsync(ct))
        {
            var have = await c.ExecuteScalarAsync<int>("SELECT count(*) FROM game_base");
            if (force || have == 0 || !File.Exists(full))
            {
                byte[] body;
                if (File.Exists(full)) body = new Decompressor().Unwrap(await File.ReadAllBytesAsync(full, ct)).ToArray();
                else
                {
                    body = await factory.CreateClient(HttpClientName).GetByteArrayAsync("base_items.json", ct);
                    Directory.CreateDirectory(Path.GetDirectoryName(full)!);
                    await File.WriteAllBytesAsync(full + ".tmp", new Compressor(12).Wrap(body).ToArray(), ct);
                    File.Move(full + ".tmp", full, overwrite: true);
                }
                var bases = Parse(body);
                await using var tx = await c.BeginTransactionAsync(ct);
                await c.ExecuteAsync("TRUNCATE game_base", transaction: tx);
                await c.ExecuteAsync("""
                    INSERT INTO game_base (path, name, item_class, drop_level, tags, loaded_at)
                    VALUES (@Path, @Name, @ItemClass, @DropLevel, @Tags, now())
                    """, bases, tx);
                await tx.CommitAsync(ct);
                loaded = bases.Count;
                log.LogInformation("source={Source}: loaded {Bases} base items ({Day})", "gamedata", loaded, day);
            }
        }
        var items = await ApplyAsync(ct);
        return (loaded, items);
    }

    public static List<Base> Parse(byte[] json)
    {
        var root = JsonNode.Parse(json) as JsonObject ?? [];
        var list = new List<Base>();
        foreach (var (path, node) in root)
        {
            if (node is not JsonObject o) continue;
            var name = (string?)o["name"];
            if (string.IsNullOrWhiteSpace(name) || name.StartsWith("[DNT", StringComparison.Ordinal)) continue;
            var tags = (o["tags"] as JsonArray ?? []).Select(t => (string?)t).OfType<string>().ToArray();
            list.Add(new Base(path, name, (string?)o["item_class"] ?? "", (int?)o["drop_level"] ?? 0, tags));
        }
        return list;
    }

    /// <summary>Gives every item with game data its real name, group, class and drop level (new items too).</summary>
    public async Task<int> ApplyAsync(CancellationToken ct = default)
    {
        await using var c = await db.OpenAsync(ct);
        var rows = (await c.QueryAsync<(int id, string itemClass, string[] tags)>(new CommandDefinition("""
            SELECT i.id, g.item_class, g.tags FROM item i JOIN game_base g ON g.path = i.path
            """, cancellationToken: ct))).ToList();
        foreach (var r in rows)
            await c.ExecuteAsync("""
                UPDATE item i SET name = g.name, item_class = g.item_class, drop_level = g.drop_level, mapped = true,
                       tags = i.tags || jsonb_build_object('cx_category', coalesce(i.tags->>'cx_category', i.category)),
                       category = @group
                FROM game_base g WHERE g.path = i.path AND i.id = @id
                  AND (i.item_class IS DISTINCT FROM g.item_class OR i.name IS DISTINCT FROM g.name
                       OR i.category IS DISTINCT FROM @group OR i.drop_level IS DISTINCT FROM g.drop_level)
                """, new { r.id, group = ItemGroups.Of(r.itemClass, r.tags) });
        return rows.Count;
    }
}
