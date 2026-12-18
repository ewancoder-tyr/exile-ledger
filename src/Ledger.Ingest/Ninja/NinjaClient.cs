using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Dapper;
using Ledger.Data;
using Microsoft.Extensions.Logging;

namespace Ledger.Ingest.Ninja;

public sealed record NinjaLeague(string Id, string Name);

public sealed record NinjaItem(string Id, string Name, string? Image, string? Category, string? ImageLeaf);

public sealed record NinjaLine(string Id, double? PrimaryValue, double? VolumePrimaryValue, string? MaxVolumeCurrency, double? MaxVolumeRate, JsonNode Raw);

public sealed record NinjaOverview(IReadOnlyList<NinjaItem> Items, IReadOnlyList<NinjaLine> Lines);

/// <summary>poe.ninja PoE2 economy API (https://poe.ninja/docs/api). A convenience and cross-check, not a source of truth.</summary>
public sealed class NinjaClient(IHttpClientFactory factory)
{
    public const string HttpClientName = "ninja";
    public static readonly Uri DefaultBase = new("https://poe.ninja/poe2/api/economy/");

    public static readonly string[] ExchangeTypes =
    [
        "Currency", "Fragments", "Abyss", "UncutGems", "LineageSupportGems", "Essences", "SoulCores",
        "Idols", "Runes", "Ritual", "Expedition", "Delirium", "Breach", "Verisium",
    ];

    /// <summary>Stash-item overview types for PoE2 (listing-based prices for items the exchange does not trade).</summary>
    public static readonly string[] ItemTypes =
    [
        "UniqueWeapons", "UniqueArmours", "UniqueAccessories", "UniqueFlasks", "UniqueCharms", "UniqueJewels",
        "UniqueSanctumRelics", "UniqueTablets", "PrecursorTablets",
    ];

    /// <summary>Fields of an item line too bulky to keep in every hourly snapshot (they never change for a unique).</summary>
    private static readonly string[] BulkyFields =
    [
        "implicitModifiers", "explicitModifiers", "grantedSkillModifiers", "propertyModifiers", "requirementModifiers",
        "utilityModifiers", "mutatedModifiers", "flavourText", "tradeInfo", "tradeFilter",
    ];

    public async Task<(string? Primary, IReadOnlyList<JsonObject> Lines)?> ItemOverviewAsync(string league, string type, CancellationToken ct = default)
    {
        using var resp = await factory.CreateClient(HttpClientName)
            .GetAsync($"stash/current/item/overview?league={Uri.EscapeDataString(league)}&type={Uri.EscapeDataString(type)}", ct);
        if (!resp.IsSuccessStatusCode) return null;
        return ParseItemOverview(await resp.Content.ReadAsStringAsync(ct));
    }

    public static (string? Primary, IReadOnlyList<JsonObject> Lines) ParseItemOverview(string json)
    {
        var root = JsonNode.Parse(json) as JsonObject ?? [];
        var primary = (string?)root["core"]?["primary"];
        var lines = (root["lines"] as JsonArray ?? []).OfType<JsonObject>().Select(o =>
        {
            var copy = (JsonObject)o.DeepClone();
            foreach (var f in BulkyFields) copy.Remove(f);
            return copy;
        }).ToList();
        return (primary, lines);
    }

    public async Task<IReadOnlyList<NinjaLeague>> LeaguesAsync(CancellationToken ct = default)
    {
        var json = await factory.CreateClient(HttpClientName).GetStringAsync("leagues", ct);
        return ParseLeagues(json);
    }

    public async Task<NinjaOverview?> ExchangeOverviewAsync(string league, string type, CancellationToken ct = default)
    {
        using var resp = await factory.CreateClient(HttpClientName)
            .GetAsync($"exchange/current/overview?league={Uri.EscapeDataString(league)}&type={Uri.EscapeDataString(type)}", ct);
        if (!resp.IsSuccessStatusCode) return null;
        return ParseOverview(await resp.Content.ReadAsStringAsync(ct));
    }

    public static IReadOnlyList<NinjaLeague> ParseLeagues(string json)
    {
        var node = JsonNode.Parse(json);
        var arr = node as JsonArray ?? node?["leagues"] as JsonArray ?? [];
        return arr.OfType<JsonObject>()
            .Select(o => new NinjaLeague((string?)o["id"] ?? "", (string?)o["name"] ?? (string?)o["id"] ?? ""))
            .Where(l => l.Name.Length > 0).ToList();
    }

    public static NinjaOverview ParseOverview(string json)
    {
        var root = JsonNode.Parse(json) as JsonObject ?? [];
        var items = new Dictionary<string, NinjaItem>();
        foreach (var src in new[] { root["items"] as JsonArray, root["core"]?["items"] as JsonArray })
            foreach (var o in (src ?? []).OfType<JsonObject>())
            {
                var id = (string?)o["id"];
                if (id is null || items.ContainsKey(id)) continue;
                var image = (string?)o["image"];
                items[id] = new NinjaItem(id, (string?)o["name"] ?? id, image, (string?)o["category"], ImageLeaf(image));
            }
        var lines = (root["lines"] as JsonArray ?? []).OfType<JsonObject>()
            .Select(o => new NinjaLine((string?)o["id"] ?? "", Num(o["primaryValue"]), Num(o["volumePrimaryValue"]),
                (string?)o["maxVolumeCurrency"], Num(o["maxVolumeRate"]), o.DeepClone()))
            .Where(l => l.Id.Length > 0).ToList();
        return new NinjaOverview(items.Values.ToList(), lines);
    }

    private static double? Num(JsonNode? n) => n is JsonValue v && v.TryGetValue<double>(out var d) ? d : null;

    /// <summary>
    /// Image URLs look like <c>/gen/image/&lt;base64 json&gt;/&lt;hash&gt;/CurrencyModValues.png</c>; the base64 holds
    /// the art path (<c>2DItems/Currency/CurrencyModValues</c>). Its last segment usually equals the leaf of the
    /// CX metadata path. Returns that leaf, or the file name without extension.
    /// </summary>
    public static string? ImageLeaf(string? image)
    {
        if (string.IsNullOrEmpty(image)) return null;
        var parts = image.Split('/', StringSplitOptions.RemoveEmptyEntries);
        var genIdx = Array.IndexOf(parts, "image");
        if (genIdx >= 0 && genIdx + 1 < parts.Length)
        {
            try
            {
                var b64 = parts[genIdx + 1].Replace('-', '+').Replace('_', '/');
                b64 = b64.PadRight(b64.Length + (4 - b64.Length % 4) % 4, '=');
                var decoded = Encoding.UTF8.GetString(Convert.FromBase64String(b64));
                using var doc = JsonDocument.Parse(decoded);
                foreach (var el in doc.RootElement.EnumerateArray())
                    if (el.ValueKind == JsonValueKind.Object && el.TryGetProperty("f", out var f) && f.GetString() is { } art)
                        return art[(art.LastIndexOf('/') + 1)..];
            }
            catch (Exception e) when (e is FormatException or JsonException or InvalidOperationException)
            {
                // fall through to the file name
            }
        }
        var file = parts.LastOrDefault();
        return file is null ? null : Path.GetFileNameWithoutExtension(file);
    }
}

/// <summary>
/// Pulls exchange overviews for the current poe.ninja leagues, stores them as snapshots, and maps display names onto
/// CX item paths by matching the art leaf to the metadata leaf (only unique matches are applied).
/// </summary>
public sealed class NinjaNameMapper(NinjaClient client, Db db, ILogger<NinjaNameMapper> log)
{
    private static bool IsTierPrefixed(string name) =>
        name.StartsWith("Greater ", StringComparison.Ordinal) || name.StartsWith("Perfect ", StringComparison.Ordinal) ||
        name.StartsWith("Lesser ", StringComparison.Ordinal);

    public async Task<(int mapped, int unmapped)> SyncAsync(int maxLeagues = 2, CancellationToken ct = default)
    {
        var leagues = (await client.LeaguesAsync(ct)).Take(maxLeagues).ToList();
        var candidates = new Dictionary<string, List<NinjaItem>>(StringComparer.OrdinalIgnoreCase);
        var ts = DateTime.UtcNow;

        await using var c = await db.OpenAsync(ct);
        foreach (var league in leagues)
            foreach (var type in NinjaClient.ExchangeTypes)
            {
                NinjaOverview? ov;
                try { ov = await client.ExchangeOverviewAsync(league.Name, type, ct); }
                catch (HttpRequestException e)
                {
                    log.LogWarning("source={Source} league={League}: {Type} failed: {Error}", "ninja", league.Name, type, e.Message);
                    continue;
                }
                if (ov is null) continue;
                foreach (var it in ov.Items)
                    if (it.ImageLeaf is not null)
                    {
                        if (!candidates.TryGetValue(it.ImageLeaf, out var set)) candidates[it.ImageLeaf] = set = [];
                        if (set.All(x => x.Name != it.Name)) set.Add(it);
                    }
                foreach (var line in ov.Lines)
                    await c.ExecuteAsync("""
                        INSERT INTO ninja_snapshot (ts, league, type, item, primary_value, volume, max_volume_currency, max_volume_rate, raw)
                        VALUES (@ts, @league, @type, @item, @pv, @vol, @mvc, @mvr, @raw::jsonb) ON CONFLICT DO NOTHING
                        """, new { ts, league = league.Name, type, item = line.Id, pv = line.PrimaryValue, vol = line.VolumePrimaryValue,
                                   mvc = line.MaxVolumeCurrency, mvr = line.MaxVolumeRate, raw = line.Raw.ToJsonString() });
                await Task.Delay(TimeSpan.FromSeconds(1), ct);
            }

        foreach (var league in leagues)
            foreach (var type in NinjaClient.ItemTypes)
            {
                (string? Primary, IReadOnlyList<JsonObject> Lines)? ov;
                try { ov = await client.ItemOverviewAsync(league.Id, type, ct); }
                catch (HttpRequestException e)
                {
                    log.LogWarning("source={Source} league={League}: {Type} failed: {Error}", "ninja", league.Name, type, e.Message);
                    continue;
                }
                if (ov is null) continue;
                foreach (var o in ov.Value.Lines)
                {
                    var itemId = (string?)o["itemId"] ?? (string?)o["detailsId"] ?? o["id"]?.ToString();
                    var name = (string?)o["name"];
                    if (itemId is null || name is null) continue;
                    var variant = (string?)o["variant"];
                    var corrupted = (bool?)o["corrupted"] ?? false;
                    var key = itemId + (variant is null ? "" : "|" + variant) + (corrupted ? "|corrupted" : "");
                    await c.ExecuteAsync("""
                        INSERT INTO ninja_item_snapshot (ts, league, type, item_key, name, base_type, category, primary_value, primary_ccy,
                                                         listing_count, level_required, icon, raw)
                        VALUES (@ts, @league, @type, @key, @name, @baseType, @category, @pv, @ccy, @listings, @level, @icon, @raw::jsonb)
                        ON CONFLICT DO NOTHING
                        """, new { ts, league = league.Name, type, key, name, baseType = (string?)o["baseType"], category = (string?)o["category"],
                                   pv = (double?)o["primaryValue"], ccy = ov.Value.Primary, listings = (int?)o["listingCount"],
                                   level = (int?)o["levelRequired"], icon = (string?)o["icon"], raw = o.ToJsonString() });
                }
                await Task.Delay(TimeSpan.FromSeconds(1), ct);
            }

        // Tiers share art (Exalted / Greater Exalted / Perfect Exalted): the metadata leaf belongs to the single
        // un-prefixed base name. Leaves with several base names (or only prefixed ones) stay unmapped.
        var byLeaf = new Dictionary<string, NinjaItem>(StringComparer.OrdinalIgnoreCase);
        var ambiguous = new List<string>();
        foreach (var (leaf, set) in candidates)
        {
            var pick = set.Count == 1 ? set : set.Where(x => !IsTierPrefixed(x.Name)).ToList();
            if (pick.Count == 1) byLeaf[leaf] = pick[0];
            else ambiguous.Add(leaf);
        }
        var items = await c.QueryAsync<(int id, string path)>("SELECT id, path FROM item");
        int mapped = 0, unmapped = 0;
        foreach (var (id, path) in items)
        {
            var leaf = path[(path.LastIndexOf('/') + 1)..];
            if (!ambiguous.Contains(leaf) && byLeaf.TryGetValue(leaf, out var n))
            {
                await c.ExecuteAsync("UPDATE item SET name = CASE WHEN item_class IS NULL THEN @name ELSE name END, ninja_id = @nid, image_url = @img, mapped = true, tags = tags || jsonb_build_object('ninja_category', @cat::text) WHERE id = @id",
                    new { id, name = n.Name, nid = n.Id, img = ImageUrl(n.Image), cat = n.Category });
                mapped++;
            }
            else unmapped++;
        }
        if (ambiguous.Count > 0)
            log.LogInformation("source={Source}: ambiguous art leaves left unmapped: {Leaves}", "ninja", string.Join(", ", ambiguous));
        log.LogInformation("source={Source}: {Leagues} leagues, {Known} ninja items; mapped {Mapped}, unmapped {Unmapped}",
            "ninja", leagues.Count, byLeaf.Count, mapped, unmapped);
        return (mapped, unmapped);
    }

    /// <summary>poe.ninja gives either a CDN path or, for PoE2, a full URL (assets.poe.ninja): only a path gets the CDN host.</summary>
    public static string? ImageUrl(string? image) =>
        image is null ? null : Uri.TryCreate(image, UriKind.Absolute, out var u) && u.Scheme is "http" or "https" ? image : "https://web.poecdn.com/" + image.TrimStart('/');
}
