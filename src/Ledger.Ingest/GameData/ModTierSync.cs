using System.Text.Json;
using System.Text.Json.Nodes;
using Dapper;
using Ledger.Core.Analytics;
using Ledger.Data;
using Microsoft.Extensions.Logging;
using ZstdSharp;

namespace Ledger.Ingest.GameData;

/// <summary>
/// The modifier tier ladders of every equipment base, so a pasted item's modifiers are judged by tier (T1 = best) the way
/// the overlay tools (Exiled Exchange 2, Scalpel) show them. Source: the same game-data export as base_items.json
/// (repoe-fork, PoE2 build): <c>mods_by_base.json</c> (item class → tag set → bases and the modifier ids each can roll, with
/// their required level) and <c>mods.json</c> (each modifier's text with its roll range). Downloaded at most once a day;
/// raw copies and the compact result (<c>mod_tiers.json.zst</c>) are kept under <c>&lt;DataDir&gt;/gamedata/&lt;date&gt;/</c>.
/// </summary>
public sealed class ModTierSync(IHttpClientFactory factory, Db db, RawStore raw, ModTierStore store, TimeProvider time, ILogger<ModTierSync> log)
{
    public const string FileName = "mod_tiers.json.zst";

    public async Task<int> SyncAsync(bool force = false, CancellationToken ct = default)
    {
        var day = time.GetUtcNow().UtcDateTime.ToString("yyyy-MM-dd");
        var outRel = Path.Combine("gamedata", day, FileName);
        if (!force && File.Exists(raw.FullPath(outRel)))
        {
            if (store.Current.Ladders.Count == 0) store.Reload();
            return 0;
        }
        var mods = await GetAsync("mods.json", day, ct);
        var byBase = await GetAsync("mods_by_base.json", day, ct);
        Dictionary<string, string> names;
        await using (var c = await db.OpenAsync(ct))
            names = (await c.QueryAsync<(string path, string name)>(new CommandDefinition("SELECT path, name FROM game_base", cancellationToken: ct)))
                .GroupBy(x => x.path).ToDictionary(g => g.Key, g => g.First().name);
        var data = Build(mods, byBase, names);
        var full = raw.FullPath(outRel);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        await File.WriteAllBytesAsync(full + ".tmp", new Compressor(12).Wrap(JsonSerializer.SerializeToUtf8Bytes(data)).ToArray(), ct);
        File.Move(full + ".tmp", full, overwrite: true);
        store.Reload();
        log.LogInformation("source={Source}: {Bases} bases, {Sets} tag sets, {Ladders} modifier ladders ({Day})", "gamedata", data.Bases.Count, data.Sets.Count, data.Ladders.Count, day);
        return data.Ladders.Count;
    }

    private async Task<byte[]> GetAsync(string file, string day, CancellationToken ct)
    {
        var full = raw.FullPath(Path.Combine("gamedata", day, file + ".zst"));
        if (File.Exists(full)) return new Decompressor().Unwrap(await File.ReadAllBytesAsync(full, ct)).ToArray();
        var body = await factory.CreateClient(GameDataSync.HttpClientName).GetByteArrayAsync(file, ct);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        await File.WriteAllBytesAsync(full + ".tmp", new Compressor(12).Wrap(body).ToArray(), ct);
        File.Move(full + ".tmp", full, overwrite: true);
        return body;
    }

    /// <summary>Equipment classes whose bases get ladders (everything a rare can be).</summary>
    private static bool IsEquipment(string itemClass) => itemClass.Length > 0 && !NotEquipment.Contains(itemClass);

    private static readonly HashSet<string> NotEquipment = new(StringComparer.Ordinal)
    {
        "Stackable Currency", "Incubators", "Delve Socketable Currency", "Delve Stackable Socketable Currency", "Microtransactions", "Hidden Items",
        "Fishing Rods", "Quest Items", "Map Fragments", "Incursion Items", "Skill Gems", "Support Gems", "Augment", "Breachstones", "Vault Keys",
        "Currency", "Pantheon Souls", "Pieces", "Atlas Upgrade Items", "Contracts", "Blueprints", "Heist Gear", "Heist Tools", "Heist Cloaks",
        "Heist Brooches", "Heist Targets", "Misc Map Items", "Expedition Logbooks", "Expedition Logbook", "Omen", "Archnemesis Mods", "Memories",
        "Trial Coins", "Instance Local Items", "Uncut Skill Gems", "Pinnacle Keys", "Inscribed Ultimatum", "Divination Cards", "Uncut Support Gems",
        "Uncut Spirit Gems", "Transcendent Arm", "Transcendent Leg", "Wombgifts", "Sentinels",
    };

    /// <summary>Pure: the two export files and base path → name → compact ladders. Public for tests.</summary>
    public static ModTierData Build(byte[] modsJson, byte[] byBaseJson, IReadOnlyDictionary<string, string> baseNames)
    {
        var mods = JsonNode.Parse(modsJson) as JsonObject ?? [];
        var byBase = JsonNode.Parse(byBaseJson) as JsonObject ?? [];
        var ladders = new List<ModLadder>();
        var ladderIndex = new Dictionary<string, int>(StringComparer.Ordinal);
        var sets = new List<IReadOnlyList<int>>();
        var setIndex = new Dictionary<string, int>(StringComparer.Ordinal);
        var bases = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

        foreach (var (cls, tagSets) in byBase)
        {
            if (!IsEquipment(cls) || tagSets is not JsonObject ts) continue;
            foreach (var (tags, node) in ts)
            {
                if (node is not JsonObject entry || entry["mods"] is not JsonObject pool) continue;
                var ids = new List<int>();
                foreach (var gen in new[] { "prefix", "suffix" })
                {
                    if (pool[gen] is not JsonObject types) continue;
                    foreach (var (_, typeNode) in types)
                    {
                        if (typeNode is not JsonObject members) continue;
                        // One ladder per line of the modifier text (a hybrid modifier has two).
                        var lines = new Dictionary<int, List<(int Level, string Line)>>();
                        var hybrid = false;
                        foreach (var (modId, levelNode) in members)
                        {
                            if (mods[modId] is not JsonObject mod || (string?)mod["text"] is not { Length: > 0 } text) continue;
                            if (mod["is_essence_only"]?.GetValue<bool>() == true) continue;
                            var level = levelNode?.GetValue<int>() ?? (int?)mod["required_level"] ?? 0;
                            var split = ModTiers.StripMarkup(text).Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                            if (split.Length > 1) hybrid = true;
                            for (var i = 0; i < split.Length; i++)
                                (lines.TryGetValue(i, out var l) ? l : lines[i] = []).Add((level, split[i]));
                        }
                        foreach (var (_, steps) in lines)
                        {
                            var shaped = steps.Select(s => (s.Level, s.Line, Shape: ModTiers.Shape(s.Line), Range: ModTiers.FirstRange(s.Line)))
                                .Where(s => s.Range is not null).ToList();
                            // A ladder is one shape; a type whose lines differ in shape splits by shape.
                            foreach (var g in shaped.GroupBy(s => s.Shape))
                            {
                                var ladder = new ModLadder(g.Key, gen,
                                    g.OrderByDescending(s => s.Level).ThenByDescending(s => s.Range!.Value.Max)
                                        .Select(s => new ModTierStep(s.Level, s.Range!.Value.Min, s.Range!.Value.Max)).ToList(), hybrid);
                                var key = JsonSerializer.Serialize(ladder);
                                if (!ladderIndex.TryGetValue(key, out var li)) { li = ladders.Count; ladders.Add(ladder); ladderIndex[key] = li; }
                                ids.Add(li);
                            }
                        }
                    }
                }
                if (ids.Count == 0) continue;
                ids.Sort();
                var setKey = string.Join(',', ids);
                if (!setIndex.TryGetValue(setKey, out var si)) { si = sets.Count; sets.Add(ids); setIndex[setKey] = si; }
                var forSale = !tags.Contains("not_for_sale", StringComparison.Ordinal);
                foreach (var b in entry["bases"] as JsonArray ?? [])
                    if ((string?)b is { } path && baseNames.TryGetValue(path, out var name) && (forSale || !bases.ContainsKey(name)))
                        bases[name] = si;
            }
        }
        return new ModTierData(bases, sets, ladders);
    }
}

/// <summary>The current modifier ladders, loaded from the newest <c>mod_tiers.json.zst</c>; empty until the first sync.</summary>
public sealed class ModTierStore(RawStore raw, ILogger<ModTierStore> log)
{
    private ModTierData? current;
    private readonly Lock gate = new();

    public ModTierData Current
    {
        get
        {
            if (current is { } c) return c;
            lock (gate) return current ??= Load();
        }
    }

    public void Reload() { lock (gate) current = Load(); }

    private ModTierData Load()
    {
        var dir = raw.FullPath("gamedata");
        if (!Directory.Exists(dir)) return ModTierData.Empty;
        var newest = Directory.GetDirectories(dir).OrderDescending()
            .Select(d => Path.Combine(d, ModTierSync.FileName)).FirstOrDefault(File.Exists);
        if (newest is null) return ModTierData.Empty;
        try
        {
            var bytes = new Decompressor().Unwrap(File.ReadAllBytes(newest)).ToArray();
            return JsonSerializer.Deserialize<ModTierData>(bytes) ?? ModTierData.Empty;
        }
        catch (Exception ex) when (ex is JsonException or IOException or ZstdException)
        {
            log.LogWarning(ex, "source={Source}: could not read {File}", "gamedata", newest);
            return ModTierData.Empty;
        }
    }

    /// <summary>The item with its explicit modifiers read against its base's ladders.</summary>
    public Ledger.Core.ItemText WithRolls(Ledger.Core.ItemText item) => item with { Rolls = ModTiers.Read(Current, item) };
}
