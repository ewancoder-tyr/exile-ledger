using System.Globalization;
using Dapper;
using Ledger.Core;
using Ledger.Core.Analytics;

namespace Ledger.App.Api;

/// <summary>
/// Find: one search over everything the app knows (exchange items, uniques, non-unique bases, or an item pasted from the
/// game with Ctrl+C), answered with one dossier that gathers what the other pages show for that item: the Decide verdict,
/// the Loot reading, live market numbers, when past leagues peaked, purchasing power against Divines, the where-to-hold
/// row, patch caveats, what you hold and its variants. The numbers are the same ones those pages show (same context bar
/// span and rules); this only gathers them and writes the consolidated reading.
/// </summary>
public sealed partial class PlayerApi
{
    /// <summary>How many other matches a lookup lists next to the one it opens.</summary>
    public const int LookupMatches = 12;

    /// <summary>Everything searchable, for the search box's suggestions: one entry per Decide row.</summary>
    public async Task<IReadOnlyList<LookupHitDto>> LookupIndexAsync(int? user, CancellationToken ct) =>
        (await DecideCoreAsync(user, ct)).Dto.Rows.Select(Hit).ToList();

    private static LookupHitDto Hit(DecideRowDto r) =>
        new(r.Key, r.Kind, r.Name, r.BaseType, r.Group, r.PriceDiv, r.Decision, r.Label, r.Icon, BaseItemLevel(r.Key));

    /// <summary>The minimum item level in a base key ("b:Sinister Quarterstaff|81" → 81).</summary>
    private static int? BaseItemLevel(string key) =>
        key.StartsWith("b:", StringComparison.Ordinal) && key.LastIndexOf('|') is var bar and > 0
        && int.TryParse(key[(bar + 1)..], NumberStyles.Integer, CultureInfo.InvariantCulture, out var l) ? l : null;

    /// <summary>
    /// Look something up: <paramref name="key"/> (a Decide key) opens that asset; otherwise <paramref name="q"/> is a name to
    /// search for or an item's text copied from the game. The best match gets the dossier, the rest are listed.
    /// </summary>
    public async Task<LookupDto> LookupAsync(int? user, string? q, string? key, CancellationToken ct)
    {
        var res = await DecideCoreAsync(user, ct);
        var rows = res.Dto.Rows;
        var text = (q ?? "").Trim();
        var parsed = text.Contains('\n') && ItemText.Parse(text) is { } it ? modTiers.WithRolls(it) : null;
        var parsedDto = parsed is null ? null
            : new LookupParsedDto(parsed.ItemClass, parsed.Rarity, parsed.Name, parsed.BaseType, parsed.StackSize, parsed.ItemLevel, parsed.Corrupted);

        List<DecideRowDto> ranked;
        if (key is { Length: > 0 }) ranked = rows.Where(r => r.Key == key).ToList();
        else if (parsed is not null) ranked = MatchParsed(rows, parsed);
        else ranked = MatchText(rows, text);

        // A base name typed by hand (a waystone tier, a jewel, any equipment base): read like a plain drop of that base,
        // unless something the app prices or keeps a reference row for has exactly that name.
        if (key is not { Length: > 0 } && parsed is null && !ranked.Any(r => r.Name.Equals(text, StringComparison.OrdinalIgnoreCase))
            && await TypedBaseAsync(text, ct) is { } typed)
            return new LookupDto(text, null, ranked.Take(LookupMatches).Select(Hit).ToList(), await DossierAsync(user, res, OtherRow(typed), typed, ct), null);

        var matches = ranked.Take(LookupMatches + 1).Select(Hit).ToList();
        if (ranked.Count > 0)
            return new LookupDto(text, parsedDto, matches.Skip(1).ToList(), await DossierAsync(user, res, ranked[0], parsed, ct), null);

        // An exchange item past leagues did not trade at this league age (a Mirror of Kalandra in the first days): no price or
        // verdict yet, but its typical price in later phases is known.
        if (parsed is null or { Rarity: "Currency" })
        {
            var known = rows.Where(r => r.ItemId is not null).Select(r => r.ItemId!.Value).ToHashSet();
            var phase = res.Ctx.FromPhase.Label;
            var unpriced = (await ItemNamesAsync(ct)).Where(kv => !known.Contains(kv.Key)).Select(kv => new DecideRowDto($"c:{kv.Key}", "currency", kv.Key,
                kv.Value.Name, null, kv.Value.Category, null, null, nameof(Decision.Check), Decide.Label(Decision.Check),
                Loc.T($"Past leagues barely traded it on the exchange at this league age ({phase}), so there is no price or verdict yet. The timeline shows what it usually cost in later phases; check the exchange before selling.",
                    $"В прошлых лигах им почти не торговали на бирже в этом возрасте лиги ({phase}), поэтому цены и вердикта пока нет. На шкале — его обычная цена в следующих фазах; перед продажей проверьте биржу."),
                null, null, null, null, null, null, null, false, null, null, null, null, null, null, null, null, null, null, null)).ToList();
            var found = MatchText(unpriced, parsed?.Name ?? text);
            if (found.Count > 0)
                return new LookupDto(text, parsedDto, found.Skip(1).Take(LookupMatches).Select(Hit).ToList(), await DossierAsync(user, res, found[0], parsed, ct), null);
        }

        // A non-unique drop no reference row knows, or one whose modifiers carry the verdict: read the item itself.
        if (parsed is { Rarity: "Rare" or "Magic" or "Normal" })
            return new LookupDto(text, parsedDto, [], await DossierAsync(user, res, OtherRow(parsed), parsed, ct), null);
        var message = text.Length == 0
            ? Loc.T("Type a name (currency, unique, base) or paste an item copied in game with Ctrl+C.",
                "Введите название (валюта, уникальный предмет, база) или вставьте предмет, скопированный в игре через Ctrl+C.")
            : parsed is not null
                ? Loc.T($"Nothing known as {parsed.Name}{(parsed.BaseType is null ? "" : $" ({parsed.BaseType})")}. It is probably rare enough that nobody lists it, or cheap enough that nobody bothers: check the trade site by hand if you are unsure.",
                    $"Ничего не известно о {parsed.Name}{(parsed.BaseType is null ? "" : $" ({parsed.BaseType})")}. Вероятно, его никто не выставляет (слишком редкий) или не утруждается (слишком дешёвый): если сомневаетесь, проверьте сайт торговли вручную.")
                : Loc.T($"Nothing matches \"{text}\". Try part of the name, or paste the item from the game (Ctrl+C).",
                    $"Ничего не найдено по «{text}». Попробуйте часть названия или вставьте предмет из игры (Ctrl+C).");
        return new LookupDto(text, parsedDto, [], null, message);
    }

    /// <summary>Rows for an item pasted from the game: uniques by name and base, bases by the reference table, the rest by name.</summary>
    private static List<DecideRowDto> MatchParsed(IReadOnlyList<DecideRowDto> rows, ItemText item)
    {
        var name = item.Name.Trim();
        if (item.Rarity.Equals("Unique", StringComparison.OrdinalIgnoreCase))
        {
            var named = rows.Where(r => r.Kind == "unique" && r.Name.Equals(name, StringComparison.OrdinalIgnoreCase))
                .OrderByDescending(r => item.BaseType is not null && string.Equals(r.BaseType, item.BaseType, StringComparison.OrdinalIgnoreCase))
                .ThenByDescending(r => r.PriceDiv is not null).ToList();
            // Unidentified: only the base is known; every unique on it is a candidate, the most valuable first.
            return named.Count > 0 || !(item.Unidentified || item.BaseType is null) ? named
                : rows.Where(r => r.Kind == "unique" && string.Equals(r.BaseType, name, StringComparison.OrdinalIgnoreCase))
                    .OrderByDescending(r => r.PriceDiv ?? 0).ToList();
        }
        if (item.Rarity is "Rare" or "Magic" or "Normal")
        {
            // Modifiers, waystone tiers and jewels are read from the item itself (DropCheck); only a plain wanted base
            // opens its reference row, which also carries the timing of bases like it.
            var read = DropCheck.Read(item);
            if (read.Signals.Count > 0 || read.Use || item.Unidentified || IsReadByKind(item)) return [];
            var hit = NonUnique.Match(item.BaseType ?? item.Name, item.ItemLevel);
            if (hit is null) return [];
            var key = $"b:{hit.BaseType}|{hit.MinItemLevel}";
            return rows.Where(r => r.Key == key).Concat(rows.Where(r => r.Kind == "base" && r.Key != key && r.Name == hit.BaseType)).ToList();
        }
        var currency = rows.Where(r => r.Kind == "currency" && r.ItemId is not null).ToList();
        // Uncut gems: the level line picks the exchange item ("Uncut Skill Gem (Level 19)"), never the most traded level.
        name = item.LookupName.Trim();
        var exact = currency.Where(r => r.Name.Equals(name, StringComparison.OrdinalIgnoreCase)).ToList();
        if (exact.Count > 0) return exact;
        if (item.GemLevel is not null && name.StartsWith("Uncut ", StringComparison.OrdinalIgnoreCase)) return [];
        var match = HoldingsParser.Match(name, currency.Select(r => (r.ItemId!.Value, r.Name)).ToList());
        return match is { } m ? currency.Where(r => r.ItemId == m.Id).ToList() : MatchText(rows, name);
    }

    /// <summary>Waystones, tablets and jewels are judged by what they are, not by a reference base row.</summary>
    private static bool IsReadByKind(ItemText item) =>
        (item.ItemClass ?? "") is var c && (c.Contains("Waystone", StringComparison.OrdinalIgnoreCase) || c.Contains("Jewel", StringComparison.OrdinalIgnoreCase)
                                            || c.Contains("Tablet", StringComparison.OrdinalIgnoreCase) || item.Name.StartsWith("Waystone", StringComparison.OrdinalIgnoreCase));

    /// <summary>A Find row for a non-unique drop, with the verdict <see cref="DropCheck"/> reads from it.</summary>
    private static DecideRowDto OtherRow(ItemText item)
    {
        var read = DropCheck.Read(item);
        return new DecideRowDto("x:" + (item.BaseType ?? item.Name), "other", null, item.Name, item.BaseType, item.ItemClass ?? "",
            null, null, read.Decision.ToString(), Decide.Label(read.Decision), read.Reason, null, null, null, null, null, null, null, false, null, null, null, null,
            null, null, null, null, null, null, null);
    }

    /// <summary>Game-data classes a typed base name is read for, mapped to the class name the game's Ctrl+C text uses.</summary>
    private static readonly Dictionary<string, string> TypedClasses = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Map"] = "Waystones", ["Jewel"] = "Jewels", ["Body Armour"] = "Body Armours", ["Helmet"] = "Helmets", ["Glove"] = "Gloves", ["Gloves"] = "Gloves",
        ["Boots"] = "Boots", ["Shield"] = "Shields", ["Buckler"] = "Bucklers", ["Focus"] = "Foci", ["Ring"] = "Rings", ["Amulet"] = "Amulets", ["Belt"] = "Belts",
        ["Quiver"] = "Quivers", ["Wand"] = "Wands", ["Staff"] = "Staves", ["Warstaff"] = "Quarterstaves", ["Sceptre"] = "Sceptres", ["Bow"] = "Bows",
        ["Crossbow"] = "Crossbows", ["Spear"] = "Spears", ["Talisman"] = "Talismans", ["Flail"] = "Flails", ["One Hand Mace"] = "One Hand Maces",
        ["Two Hand Mace"] = "Two Hand Maces", ["One Hand Sword"] = "One Hand Swords", ["Two Hand Sword"] = "Two Hand Swords", ["One Hand Axe"] = "One Hand Axes",
        ["Two Hand Axe"] = "Two Hand Axes", ["Dagger"] = "Daggers", ["Claw"] = "Claws", ["LifeFlask"] = "Life Flasks", ["ManaFlask"] = "Mana Flasks",
        ["UtilityFlask"] = "Charms", ["Relic"] = "Relics",
    };

    /// <summary>A typed name that is a game base (exact name, case ignored), as a modifier-less normal item; null otherwise.</summary>
    private async Task<ItemText?> TypedBaseAsync(string text, CancellationToken ct)
    {
        if (text.Length < 3) return null;
        await using var c = await db.OpenAsync(ct);
        var hit = await c.QueryFirstOrDefaultAsync<(string name, string cls)?>(new CommandDefinition(
            "SELECT name, item_class FROM game_base WHERE lower(name) = lower(@text) ORDER BY drop_level DESC LIMIT 1", new { text }, cancellationToken: ct));
        if (hit is not { } h || !TypedClasses.TryGetValue(h.cls, out var cls)) return null;
        return ItemText.Parse($"Item Class: {cls}\nRarity: Normal\n{h.name}\n--------\n");
    }

    /// <summary>Rows for typed text, best first: exact name, name prefix, name contains it, every word in the name, every
    /// word in name, base or group. Ties go to what is traded most, then to what is worth most.</summary>
    public static List<DecideRowDto> MatchText(IReadOnlyList<DecideRowDto> rows, string text)
    {
        var q = text.Trim().ToLowerInvariant();
        if (q.Length == 0) return [];
        var terms = q.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        int Score(DecideRowDto r)
        {
            var name = r.Name.ToLowerInvariant();
            if (name == q) return 100;
            if (name.StartsWith(q, StringComparison.Ordinal)) return 80;
            if (name.Contains(q, StringComparison.Ordinal)) return 70;
            if (terms.All(name.Contains)) return 60;
            var hay = $"{name} {r.BaseType} {r.Group}".ToLowerInvariant();
            return terms.All(hay.Contains) ? 40 : 0;
        }
        return rows.Select(r => (r, s: Score(r))).Where(x => x.s > 0)
            .OrderByDescending(x => x.s)
            .ThenByDescending(x => x.r.PriceDiv is not null)
            .ThenByDescending(x => x.r.Vol24hDiv ?? 0)
            .ThenByDescending(x => x.r.Liquid)
            .ThenByDescending(x => x.r.PriceDiv ?? 0)
            .ThenBy(x => BaseItemLevel(x.r.Key) ?? 0)
            .Select(x => x.r).ToList();
    }

    private async Task<LookupDossierDto> DossierAsync(int? user, DecideResult res, DecideRowDto row, ItemText? parsed, CancellationToken ct)
    {
        var ctx = res.Ctx;
        var d = res.Dto;
        var rows = d.Rows;
        // The yardstick: the Divine, or the Exalted Orb in the Exalt view.
        var divId = await YardstickIdAsync(ct);
        var divineKey = divId is { } did ? $"c:{did}" : null;
        var isDivine = row.Key == divineKey;
        var nameLc = row.Name.ToLowerInvariant();

        // When to sell: past leagues' move from now to every later phase (the priors behind the verdict).
        var (curMoves, uniMoves) = await MovesFromAsync(ctx.Hardcore, ctx.From, ct);
        IReadOnlyDictionary<int, AssetPrior> moves = new Dictionary<int, AssetPrior>();
        string? movesSource = null;
        if (row.Kind == "currency" && row.ItemId is { } cid && !isDivine)
        {
            moves = curMoves.GetValueOrDefault(cid) ?? [];
            // The same "what is left of the move" adjustment Decide and Where to hold apply, so the target phase agrees.
            if (res.Store?.Cmp.Rows.FirstOrDefault(r => r.ItemId == cid)?.MovedSoFar is { } so)
                moves = moves.ToDictionary(kv => kv.Key, kv => kv.Value with
                {
                    Median = StoreOfValue.Remaining(kv.Value.Median, so), Lo = StoreOfValue.Remaining(kv.Value.Lo, so), Hi = StoreOfValue.Remaining(kv.Value.Hi, so),
                });
            movesSource = Loc.T("exchange history of past leagues", "история биржи прошлых лиг");
        }
        else if (row.Kind == "unique")
        {
            moves = uniMoves.GetValueOrDefault((nameLc, (row.BaseType ?? "").ToLowerInvariant())) ?? [];
            movesSource = Loc.T("poe2scout asking prices of past leagues", "запрашиваемые цены poe2scout прошлых лиг");
        }
        else if (row.Kind == "base")
        {
            var ex = await ExaltedIdAsync(ct) is { } exId ? curMoves.GetValueOrDefault(exId) : null;
            var dv = await DivineIdAsync(ct) is { } dvId ? curMoves.GetValueOrDefault(dvId) : null;
            moves = BaseLifecycle.From(row.Group, ctx.From, ex, dv);
            movesSource = BaseLifecycle.Source;
        }
        static double? F(double v) => double.IsFinite(v) ? v : null;
        var target = ctx.ToOrNext;
        var moveRows = moves.Where(kv => kv.Key > ctx.From).OrderBy(kv => kv.Key).Select(kv =>
        {
            var p = kv.Value;
            var o = Outlook.From(p);
            return new LookupMoveDto(kv.Key, Lifecycle.Phases[kv.Key].Label, F(p.Median), F(p.Lo), F(p.Hi), p.N, p.Agree, F(o.Expected), F(o.WorstNet),
                o.Confidence, kv.Key == target, p.N >= ctx.Rules.MinLeagues && double.IsFinite(p.Median));
        }).ToList();

        // By league age: typical price per phase and purchasing power, next to the Divine's.
        CompareDto? compare = null;
        if (row.Kind is "currency" or "unique" && divineKey is not null)
            compare = await CompareAsync(user, isDivine ? [divineKey] : [row.Key, divineKey], ct);

        // Live market numbers: the exchange for currency, poe.ninja listings for uniques.
        ItemDetailDto? market = null;
        string? marketLeague = null;
        if (row.Kind == "currency" && row.ItemId is { } mid && ctx.Dto.DataLeagueId is { } lid)
        {
            market = await queries.ItemAsync(lid, mid, ct);
            marketLeague = (await queries.LeagueAsync(lid, ct))?.Name;
        }
        UniqueRowDto? unique = null;
        IReadOnlyList<UniqueRowDto> uniqueVariants = [];
        string? uniqueLeague = null;
        if (row.Kind == "unique")
        {
            var u = await UniquesAsync(user, ct);
            uniqueLeague = u.PriceLeague;
            var same = u.Items.Where(r => StripCorrupted(r.Name).Equals(row.Name, StringComparison.OrdinalIgnoreCase)).ToList();
            var wantCorrupted = parsed?.Corrupted ?? false;
            unique = same.FirstOrDefault(r => r.Key == row.UniqueKey && IsCorrupted(r.Name) == wantCorrupted)
                     ?? same.Where(r => string.Equals(r.BaseType, row.BaseType, StringComparison.OrdinalIgnoreCase) && IsCorrupted(r.Name) == wantCorrupted)
                         .MaxBy(r => r.Listings ?? 0)
                     ?? same.FirstOrDefault(r => r.Key == row.UniqueKey)
                     ?? same.Where(r => string.Equals(r.BaseType, row.BaseType, StringComparison.OrdinalIgnoreCase)).MaxBy(r => r.Listings ?? 0);
            uniqueVariants = same.Where(r => r != unique).OrderByDescending(r => r.Listings ?? 0).ToList();
        }

        // As a drop: the Loot page's reading (sell to players, keep, low value, vendor), level-independent.
        LootEntryDto? loot = null;
        if (row.Kind is "currency" or "unique" && !isDivine)
        {
            var cands = await CandidatesAsync(ctx, ct);
            var profile = ctx.Profile with { CharacterLevel = null };
            if (row.Kind == "currency")
            {
                if (cands.Currency.FirstOrDefault(c => c.ItemId == row.ItemId) is { } c)
                    loot = ToDto(Loot.Classify([c], profile, cands.Rates)[0], null);
            }
            else
            {
                var wantCorrupted = parsed?.Corrupted ?? false;
                var hits = cands.Uniques.Where(x => StripCorrupted(x.c.Name).Equals(row.Name, StringComparison.OrdinalIgnoreCase)
                                                    && (x.c.BaseType is null || string.Equals(x.c.BaseType, row.BaseType, StringComparison.OrdinalIgnoreCase))).ToList();
                var pick = hits.OrderByDescending(x => x.c.Corrupted == wantCorrupted).ThenByDescending(x => x.c.Listings ?? 0).FirstOrDefault();
                if (pick.c is not null)
                    loot = WithPast(ToDto(Loot.Classify([pick.c], profile, cands.Rates)[0], pick.key), await UniquePriorsAsync(ctx, ct));
            }
        }

        // Where to hold: the store-of-value comparison's row (liquid exchange items and the anchors only).
        var storeDto = row.Kind == "currency" ? await StoreAsync(user, ct) : null;
        var store = storeDto?.Rows.FirstOrDefault(r => r.ItemId == row.ItemId);

        var caveats = (await CaveatsAsync(ct)).Where(c => (row.ItemId is { } iid && c.ItemId == iid)
                                                          || (row.Kind == "unique" && string.Equals(c.UniqueName, row.Name, StringComparison.OrdinalIgnoreCase))).ToList();
        var variants = rows.Where(r => r.Key != row.Key && r.Kind == row.Kind && r.Name.Equals(row.Name, StringComparison.OrdinalIgnoreCase)).ToList();
        var rules = row.Kind is "base" or "other" ? d.Rules : [];
        var price = loot is { } le && parsed?.Corrupted == true ? le.ValueDiv : row.PriceDiv;
        double? stackValue = parsed?.StackSize is { } st && st > 1 && price is { } pd ? st * pd : null;

        var points = Points(ctx, d, row, parsed, loot, market, marketLeague, unique, uniqueLeague, moveRows, store, caveats, variants.Count + uniqueVariants.Count, stackValue, isDivine);
        var answer = Answer(ctx, d, row, price, parsed, loot, unique, moveRows, compare, storeDto, rows, stackValue, isDivine,
            await ExaltedIdAsync(ct), await ChaosIdAsync(ct), divId);
        return new LookupDossierDto(row, d.From + " → " + d.To, d.Horizon, d.PriceBasis, d.ExPerDiv, d.MinSellDiv, d.DivVsBasket, ctx.Dto.Pending,
            points, loot, market, marketLeague, unique, uniqueLeague, uniqueVariants, variants, moveRows, movesSource, compare, store, caveats, rules,
            parsed?.StackSize, stackValue, divineKey, answer, Related(row, rows));
    }

    /// <summary>Related items with this app's price and verdict where it has a row for them.</summary>
    private List<LookupRelatedDto> Related(DecideRowDto row, IReadOnlyList<DecideRowDto> rows) =>
        related.For(row.Name).Take(24).Select(r =>
        {
            var hit = rows.Where(x => x.Name.Equals(r.Name, StringComparison.OrdinalIgnoreCase)
                                      && (r.Kind != "UNIQUE" || x.Kind == "unique")
                                      && (r.BaseType is null || x.BaseType is null || x.BaseType.Equals(r.BaseType, StringComparison.OrdinalIgnoreCase)))
                .OrderByDescending(x => x.PriceDiv is not null).FirstOrDefault();
            return new LookupRelatedDto(r.Direction, r.Kind, r.Name, r.BaseType, hit?.Key, hit?.PriceDiv, hit?.Decision, hit?.Label);
        }).ToList();

    /// <summary>" · a full stack of 20 ≈ …" when the pasted text gives the stack's maximum (Exiled Exchange 2's stack value).</summary>
    public static string FullStack(ItemText? parsed, double priceDiv, Rates rates) =>
        parsed?.MaxStack is { } max && max > 1 && priceDiv > 0
            ? Loc.T($" · a full stack of {max:0} ≈ {Loot.Price(priceDiv * max, rates)}", $" · полная стопка из {max:0} ≈ {Loot.Price(priceDiv * max, rates)}")
            : "";

    /// <summary>How fast it trades and against what, from the exchange quotes of the last 24 hours (the overlays show poe.ninja's
    /// volume per hour and highest-volume pair): "Trades ≈ 140 an hour, mostly against Exalted Orb (80%)."</summary>
    public static string? Flow(ItemDetailDto? market)
    {
        if (market is null || market.Quotes.Count == 0) return null;
        var total = market.Quotes.Sum(q => q.VolItem24h);
        if (total <= 0) return Loc.T("No trades on the exchange in the last 24 hours: a sale may take a while.",
            "За последние 24 часа сделок на бирже не было: продажа может занять время.");
        var top = market.Quotes.MaxBy(q => q.VolItem24h)!;
        var perHour = total / 24.0;
        var rate = perHour >= 10 ? perHour.ToString("0", CultureInfo.InvariantCulture) : perHour.ToString("0.#", CultureInfo.InvariantCulture);
        var share = (double)top.VolItem24h / total;
        return Loc.T($"Trades ≈ {rate} an hour on the exchange, mostly against {top.Quote} ({share:0%}): ask in {top.Quote} to sell fastest.",
            $"Торгуется ≈ {rate} в час на бирже, в основном за {top.Quote} ({share:0%}): быстрее всего продать за {top.Quote}.");
    }

    private static bool IsCorrupted(string name) => name.EndsWith(" (corrupted)", StringComparison.Ordinal);
    private static string StripCorrupted(string name) => IsCorrupted(name) ? name[..^" (corrupted)".Length] : name;

    /// <summary>The consolidated reading: one line per thing that matters for the decision, most important first. Every number
    /// is one the dossier also shows in full.</summary>
    private static List<LookupPointDto> Points(Ctx ctx, DecideDto d, DecideRowDto row, ItemText? parsed, LootEntryDto? loot, ItemDetailDto? market,
        string? marketLeague, UniqueRowDto? unique, string? uniqueLeague, IReadOnlyList<LookupMoveDto> moves, StoreRowDto? store,
        IReadOnlyList<CaveatDto> caveats, int variants, double? stackValue, bool isDivine)
    {
        var p = new List<LookupPointDto>();
        static string Pct(double? v) => v is { } x ? x.ToString("+0%;-0%;0%", CultureInfo.InvariantCulture) : "—";
        var ex = d.Rates();
        var basis = d.PriceBasis.TrimEnd('.');

        // The verdict itself heads the page (Row.Reason); the reading is everything around it.

        if (parsed is { Rarity: "Unique" } && (parsed.Unidentified || parsed.BaseType is null) && row.Kind == "unique"
            && !row.Name.Equals(parsed.Name, StringComparison.OrdinalIgnoreCase))
            p.Add(new("loot", Loc.T($"Unidentified {parsed.Name}: shown is the most valuable unique on this base, {row.Name}; the other candidates are listed under matches. Identify it and paste it again.",
                $"Неопознанный {parsed.Name}: показан самый ценный уникальный предмет на этой базе, {row.Name}; остальные варианты — в списке совпадений. Опознайте его и вставьте снова."), "warn"));

        // 2. As a drop (Loot page).
        if (loot is not null)
            p.Add(new("loot", Loc.T($"As a drop: {loot.Note}", $"Как дроп: {loot.Note}"), loot.Verdict is "sell" or "keep" ? "good" : "info"));
        if (row.Kind == "other" && parsed is not null)
        {
            var read = DropCheck.Read(parsed);
            if (read.Signals.Count > 0)
                p.Add(new("loot", Loc.T($"What counts on it: {string.Join(", ", read.Signals)}.", $"Что в нём ценно: {string.Join(", ", read.Signals)}."),
                    read.Decision is Decision.Sell or Decision.Check ? "good" : "info"));
            if (parsed.Rolls.Count > 0)
                p.Add(new("loot", read.Tiers.Count > 0
                    ? Loc.T($"Modifier tiers on this base (T1 = best): {string.Join("; ", read.Tiers)}.", $"Тиры свойств на этой базе (T1 — лучший): {string.Join("; ", read.Tiers)}.")
                    : Loc.T($"No modifier in a good tier: the best is {parsed.Rolls.MinBy(r => r.Tier)!.Label} {parsed.Rolls.MinBy(r => r.Tier)!.Line}.",
                        $"Ни одного свойства хорошего тира: лучшее — {parsed.Rolls.MinBy(r => r.Tier)!.Label} {parsed.Rolls.MinBy(r => r.Tier)!.Line}."), "info"));
            else if (parsed.Mods.Count == 0 && !parsed.Unidentified && parsed.WaystoneTier is null)
                p.Add(new("loot", Loc.T("No modifiers read: paste the item itself (Ctrl+C in game) to have its modifiers judged.",
                    "Свойства не прочитаны: вставьте сам предмет (Ctrl+C в игре), чтобы оценить его свойства."), "warn"));
        }
        else if (parsed is { Rarity: "Rare" } && row.Kind == "base")
            p.Add(new("loot", Loc.T("A rare's modifiers can be worth far more than its base: judge them yourself or price-check on the trade site.",
                "Свойства редкого предмета могут стоить намного больше базы: оцените их сами или проверьте цену на сайте торговли."), "warn"));

        // 3. Price, liquidity and how much you have.
        if (row.PriceDiv is { } price && price > 0 && !isDivine)
        {
            var priced = parsed?.Corrupted == true && loot is not null ? loot.ValueDiv : price;
            var liq = row.Liquidity is { Length: > 0 } l ? $" · {l}" : "";
            var stack = stackValue is { } sv ? Loc.T($" · your stack of {parsed!.StackSize:0} ≈ {Loot.Price(sv, ex)}", $" · ваша стопка из {parsed!.StackSize:0} ≈ {Loot.Price(sv, ex)}") : "";
            stack += FullStack(parsed, priced, ex);
            p.Add(new("price", Loc.T($"Worth ≈ {Loot.Price(priced, ex)} each{liq}{stack}. Prices: {basis}.",
                $"Стоит ≈ {Loot.Price(priced, ex)} за штуку{liq}{stack}. Цены: {basis}."), "info"));
            if (Flow(market) is { } flow) p.Add(new("price", flow, "info"));
        }
        else if (row.Kind is "base" or "other")
            p.Add(new("price", Loc.T("No documented price feed for bases or rares: check the trade site before listing.",
                "Документированных цен на базы и редкие предметы нет: проверьте сайт торговли перед выставлением."), "warn"));
        if (parsed is { Corrupted: true, Rarity: "Unique" } && (unique is null || !IsCorrupted(unique.Name)))
            p.Add(new("price", Loc.T("No separate price for a corrupted one: the uncorrupted price is shown, and corruption can move it either way.",
                "Отдельной цены для осквернённого нет: показана цена неосквернённого, а осквернение может сдвинуть её в любую сторону."), "warn"));
        if (row.Suspect is { } sus)
            p.Add(new("price", Loc.T($"Price not trusted: {sus}.", $"Цене нельзя доверять: {sus}."), "warn"));
        if (row.Held is { } held && held > 0)
            p.Add(new("stash", Loc.T($"You hold {held:0.##} (≈ {Loot.Price(row.HeldValueDiv ?? 0, ex)}).", $"У вас {held:0.##} (≈ {Loot.Price(row.HeldValueDiv ?? 0, ex)})."), "info"));

        // 4. Timing: when past leagues were highest and lowest from here.
        if (!isDivine)
        {
            var usable = moves.Where(m => m.Usable && m.Median is not null).ToList();
            if (usable.Count > 0)
            {
                var best = usable.MaxBy(m => m.Median!.Value)!;
                var worst = usable.MinBy(m => m.Median!.Value)!;
                var tgt = moves.FirstOrDefault(m => m.Target);
                var text = best.Median > 0
                    ? Loc.T($"Timing: past leagues were highest around {best.Label} ({Pct(best.Median)} in {Unit.Plural} from now, {best.N} leagues, {best.Agree:P0} agree)",
                        $"Время: в прошлых лигах выше всего около фазы «{best.Label}» ({Pct(best.Median)} в {Unit.One} от текущего, {best.N} {Lg(best.N)}, согласны {best.Agree:P0})")
                    : Loc.T($"Timing: past leagues only fell from here; lowest around {worst.Label} ({Pct(worst.Median)} in {Unit.Plural})",
                        $"Время: в прошлых лигах отсюда только падал; ниже всего около фазы «{worst.Label}» ({Pct(worst.Median)} в {Unit.One})");
                if (best.Median > 0 && worst.Median < 0)
                    text += Loc.T($", lowest around {worst.Label} ({Pct(worst.Median)})", $", ниже всего около фазы «{worst.Label}» ({Pct(worst.Median)})");
                if (tgt is { Median: not null })
                    text += Loc.T($". By your span's end ({tgt.Label}): {Pct(tgt.Median)}, worst league {Pct(tgt.Lo)}.",
                        $". К концу вашего периода ({tgt.Label}): {Pct(tgt.Median)}, худшая лига {Pct(tgt.Lo)}.");
                else text += ".";
                p.Add(new("timing", text, best.Median > 0 && best.Agree >= ctx.Rules.MinAgree ? "good" : worst.Median < 0 && worst.Agree >= ctx.Rules.MinAgree ? "bad" : "info"));
            }
            else if (row.Kind is "currency" or "unique")
                p.Add(new("timing", Loc.T($"Timing: too little past-league history to say when it peaks (needs {ctx.Rules.MinLeagues} leagues).",
                    $"Время: слишком мало истории прошлых лиг, чтобы сказать, когда пик (нужно {ctx.Rules.MinLeagues} {Lg(ctx.Rules.MinLeagues)})."), "warn"));
        }

        // 5. Against holding Divines: purchasing power over the span.
        if (row.VsBasket is { } vb && d.DivVsBasket is { } dvb)
            p.Add(new("power", isDivine
                ? Loc.T($"Over {d.From} → {d.To} {Unit.Plural} usually {(dvb < 0 ? "lose" : "gain")} {Math.Abs(dvb):P0} of purchasing power: the yardstick everything else is measured against.",
                    $"За период {d.From} → {d.To} {Unit.One} обычно {(dvb < 0 ? "теряет" : "прибавляет")} {Math.Abs(dvb):P0} покупательной способности: это мерило для всего остального.")
                : Loc.T($"Purchasing power over {d.From} → {d.To}: {Pct(vb)} ({Unit.Plural}: {Pct(dvb)}). {(vb > dvb ? $"It held value better than {Unit.Plural}." : $"{Unit.Plural} held value better.")}",
                    $"Покупательная способность за период {d.From} → {d.To}: {Pct(vb)} ({Unit.One}: {Pct(dvb)}). {(vb > dvb ? $"Сохранял стоимость лучше {Unit.One}." : $"{Unit.One} сохранял стоимость лучше.")}"),
                isDivine ? "info" : vb > dvb ? "good" : "info"));
        if (store is { Best: true } && !isDivine)
            p.Add(new("store", Loc.T($"Where to hold: the best store of value for this span (it beat {Unit.Plural} in every past league after costs). Keep at most a fifth of your wealth in it.",
                $"Где хранить: лучший способ сохранить стоимость за этот период (обыгрывал {Unit.One} в каждой прошлой лиге после издержек). Держите в нём не больше пятой части капитала."), "good"));

        // 6. Right now: the market's short-term move (reference only before launch: another league's last weeks).
        if (market is not null)
        {
            var m = market.Row;
            var rsi = m.Rsi14 is > 70 ? Loc.T(" · steep rise lately (RSI over 70)", " · резкий рост в последнее время (RSI выше 70)")
                : m.Rsi14 is < 30 ? Loc.T(" · steep fall lately (RSI under 30)", " · резкое падение в последнее время (RSI ниже 30)") : "";
            var pre = ctx.Dto.Pending ? Loc.T($" Before launch these numbers come from {marketLeague}: context only.", $" До старта это цифры {marketLeague}: только для справки.") : "";
            p.Add(new("market", Loc.T($"Exchange now ({marketLeague}): 24h {Pct(m.Chg24h)}, 7d {Pct(m.Chg7d)}, {m.Vol24hDiv:0} {Unit.Short} traded in 24h, traded {m.HoursTraded24h} of 24 hours{rsi}.{pre}",
                $"Биржа сейчас ({marketLeague}): 24ч {Pct(m.Chg24h)}, 7д {Pct(m.Chg7d)}, оборот {m.Vol24hDiv:0} {Unit.Short} за 24ч, торговался {m.HoursTraded24h} из 24 часов{rsi}.{pre}"), "info"));
        }
        if (unique is not null)
        {
            var pre = ctx.Dto.Pending ? Loc.T($" Before launch these listings come from {uniqueLeague}: context only.", $" До старта это предложения {uniqueLeague}: только для справки.") : "";
            p.Add(new("market", Loc.T($"Listings now ({uniqueLeague}): {unique.Listings ?? 0} listed at ≈ {Loot.Price(unique.ValueDiv, ex)}, 24h {Pct(unique.Change24h)}, 7d {Pct(unique.Change7d)}{(unique.LevelRequired is { } lr ? $", requires level {lr}" : "")}.{pre}",
                $"Предложения сейчас ({uniqueLeague}): {unique.Listings ?? 0} лотов по ≈ {Loot.Price(unique.ValueDiv, ex)}, 24ч {Pct(unique.Change24h)}, 7д {Pct(unique.Change7d)}{(unique.LevelRequired is { } rlr ? $", нужен уровень {rlr}" : "")}.{pre}"), "info"));
        }

        // 7. Patches and variants.
        foreach (var c in caveats)
            p.Add(new("patch", Loc.T($"Patch {c.Patch ?? "(unversioned)"}: {c.Note}{(c.HistoryApplies ? "" : " Past-league history may not apply.")}",
                $"Патч {c.Patch ?? "(без версии)"}: {c.Note}{(c.HistoryApplies ? "" : " История прошлых лиг может быть неприменима.")}"), "warn"));
        if (variants > 0)
            p.Add(new("variants", Loc.T($"{variants} other variant{(variants == 1 ? "" : "s")} (base, item level or corruption) priced separately: listed below.",
                $"Ещё {variants} {Loc.Plural(variants, "вариант", "варианта", "вариантов")} (база, уровень предмета или осквернение) с отдельной ценой: см. ниже."), "info"));
        return p;
    }

    private static string Lg(long n) => Loc.Plural(n, "лига", "лиги", "лиг");
}
