using Dapper;
using Ledger.Core;
using Ledger.Core.Analytics;

namespace Ledger.App.Api;

/// <summary>
/// Decide: every asset (exchange items, uniques, non-unique bases) with one verdict against the same yardstick, and the
/// purchasing-power comparison of any assets by league age. Reads precomputed tables and snapshots only.
/// </summary>
public sealed partial class PlayerApi
{
    /// <summary>A unique counts as liquid (can be bought or sold quickly) with at least this many listings.</summary>
    public const int UniqueLiquidListings = 20;

    /// <summary>The past-league move columns in the request's unit: median, worst, best, leagues, agreement.</summary>
    internal static string MoveCols(string t = "") => Unit.IsDiv
        ? $"{t}median_div, {t}lo_div, {t}hi_div, {t}n, {t}agree"
        : $"{t}median_{Unit.Current}, {t}lo_{Unit.Current}, {t}hi_{Unit.Current}, {t}n, {t}agree_{Unit.Current}";

    private static string UniqueKey(string name, string? baseType) => $"u:{name}|{baseType}";

    /// <summary>Past-league moves from <paramref name="from"/> to every later phase: exchange items by id, uniques by (name, base).</summary>
    private async Task<(Dictionary<int, Dictionary<int, AssetPrior>> Currency, Dictionary<(string, string), Dictionary<int, AssetPrior>> Uniques)>
        MovesFromAsync(bool hardcore, int from, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        var cur = await c.QueryAsync<(int item, short to, double md, double lo, double hi, short n, float agree)>(new CommandDefinition($"""
            SELECT item_id, to_phase, {MoveCols()} FROM lifecycle_move WHERE hardcore = @hardcore AND from_phase = @from
            """, new { hardcore, from = (short)from }, cancellationToken: ct));
        var uni = await c.QueryAsync<(string name, string baseType, short to, double md, double lo, double hi, short n, float agree)>(new CommandDefinition($"""
            SELECT s.name, s.base_type, m.to_phase, {MoveCols("m.")}
            FROM unique_lifecycle_move m JOIN scout_unique s ON s.scout_id = m.scout_id WHERE m.hardcore = @hardcore AND m.from_phase = @from
            """, new { hardcore, from = (short)from }, cancellationToken: ct));
        var currency = new Dictionary<int, Dictionary<int, AssetPrior>>();
        foreach (var r in cur)
            (currency.TryGetValue(r.item, out var d) ? d : currency[r.item] = [])[r.to] = new AssetPrior(r.md, r.lo, r.hi, r.n, r.agree);
        var uniques = new Dictionary<(string, string), Dictionary<int, AssetPrior>>();
        foreach (var r in uni)
        {
            var k = (r.name.ToLowerInvariant(), r.baseType.ToLowerInvariant());
            (uniques.TryGetValue(k, out var d) ? d : uniques[k] = [])[r.to] = new AssetPrior(r.md, r.lo, r.hi, r.n, r.agree);
        }
        return (currency, uniques);
    }

    /// <summary>The Decide reason for a wanted base at the player's league age and horizon: its verdict plus when to sell.</summary>
    private async Task<string> BaseTimingAsync(Ctx ctx, BaseRef hit, Decision verdict, string why, CancellationToken ct)
    {
        var from = ctx.FromPhase;
        var target = ctx.ToOrNext;
        var (curMoves, _) = await MovesFromAsync(ctx.Hardcore, from.Index, ct);
        var ex = await ExaltedIdAsync(ct) is { } exId ? curMoves.GetValueOrDefault(exId) : null;
        var div = await DivineIdAsync(ct) is { } divId ? curMoves.GetValueOrDefault(divId) : null;
        var asset = new Asset("b:" + hit.BaseType, AssetKind.Base, null, hit.BaseType, hit.ItemClass, null, false, false, null, false,
            BaseLifecycle.From(hit.ItemClass, from.Index, ex, div), (verdict, why));
        return Decide.One(asset, new DecideInput(from.Index, target, null, 0, 0, "", null, ctx.Rules)).Reason;
    }

    /// <summary>Every asset with its verdict over the context's span and rules (the same ones every page uses).</summary>
    public async Task<DecideDto> DecideAsync(int? user, CancellationToken ct) => (await DecideCoreAsync(user, ct)).Dto;

    private sealed record DecideResult(DecideDto Dto, IReadOnlyList<AssetDecision> Decisions, Ctx Ctx, StoreCore? Store);

    /// <summary>Stash-search text for the rows with one verdict (all when null), optionally only what the user holds and one
    /// kind (currency, unique, base). Fragments avoid every other name the app knows.</summary>
    public async Task<StashSearchDto> StashSearchAsync(int? user, string? verdict, bool held, string? kind, CancellationToken ct)
    {
        var rows = (await DecideCoreAsync(user, ct)).Dto.Rows;
        var targets = rows.Where(r => (verdict is not { Length: > 0 } || string.Equals(r.Decision, verdict, StringComparison.OrdinalIgnoreCase))
                                      && (!held || r.Held is > 0)
                                      && (kind is not { Length: > 0 } || string.Equals(r.Kind, kind, StringComparison.OrdinalIgnoreCase))
                                      && r.Kind is "currency" or "unique")
            .Select(r => r.Name).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (targets.Count == 0) return new([], 0, [], []);
        // The stash search also matches modifier and property lines, so fragments must avoid those too.
        var known = rows.Where(r => r.Kind is "currency" or "unique").Select(r => r.Name)
            .Concat(await KnownBaseNamesAsync(ct))
            .Concat(modTiers.Current.Ladders.Select(l => l.Shape.Replace("#", " ")))
            .Concat(StashSearch.CommonText);
        var r = StashSearch.Build(targets, known);
        return new(r.Strings, r.Covered.Count, targets.Order(StringComparer.Ordinal).ToList(), r.AlsoMatches.Take(20).ToList());
    }

    /// <summary>Every base item name in the game data (so a fragment does not light up gear bases).</summary>
    private async Task<IReadOnlyList<string>> KnownBaseNamesAsync(CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return (await Dapper.SqlMapper.QueryAsync<string>(c, new Dapper.CommandDefinition("SELECT DISTINCT name FROM game_base", cancellationToken: ct))).ToList();
    }

    private async Task<DecideResult> DecideCoreAsync(int? user, CancellationToken ct)
    {
        var ctx = await ContextAsync(user, ct);
        var from = ctx.FromPhase;
        var horizon = ctx.Dto.Horizon is { } hl && ctx.Dto.HorizonDay is { } hd ? new Horizon(hd, hl) : null;
        var target = Lifecycle.Phases[ctx.ToOrNext];
        var hardcore = ctx.Hardcore;

        var store = await StoreCoreAsync(ctx, ct);
        var (_, priceLeague, _, rates, uniques, currency, basis) = await CandidatesAsync(ctx, ct);
        var exPerDiv = rates.ExPerDiv ?? 0;
        // The yardstick: the Divine, or the Exalted Orb in the Exalt view (every "div…" name below then means it).
        var divId = await YardstickIdAsync(ct) ?? 0;
        int? divineId = await DivineIdAsync(ct), exId = await ExaltedIdAsync(ct), chaosId = await ChaosIdAsync(ct);
        var (curMoves, uniMoves) = await MovesFromAsync(hardcore, from.Index, ct);
        var caveats = await caveatRepo.ActiveAsync(ct);
        var staleItems = caveats.Where(c => c.ItemId is not null && Caveats.DropsHistory(c.Effect)).Select(c => c.ItemId!.Value).ToHashSet();
        var staleUniques = caveats.Where(c => c.UniqueName is not null && Caveats.DropsHistory(c.Effect))
            .Select(c => c.UniqueName!.ToLowerInvariant()).ToHashSet();
        var held = user is { } u ? (await player.HoldingsAsync(u, ct)).ToDictionary(h => h.ItemId, h => h.Qty) : [];
        var divVsBasket = store?.Cmp.Rows.FirstOrDefault(r => r.ItemId == divId)?.VsBasket is { } dvb && double.IsFinite(dvb) ? dvb : (double?)null;
        var divineKey = $"c:{divId}";
        var storeKey = store?.Best is { } best && best.ItemId != divId ? $"c:{best.ItemId}" : null;
        // Purchasing power and "what is left of the move" come from the where-to-hold comparison when it has the item, so
        // the two pages show the same numbers for the same span.
        var storeRows = store?.Cmp.Rows.ToDictionary(r => r.ItemId) ?? [];
        Dictionary<int, AssetPrior> Moves(int id)
        {
            var m = curMoves.GetValueOrDefault(id) ?? [];
            if (!storeRows.TryGetValue(id, out var sr) || sr.MovedSoFar is not { } so) return m;
            return m.ToDictionary(kv => kv.Key, kv => kv.Value with
            {
                Median = StoreOfValue.Remaining(kv.Value.Median, so), Lo = StoreOfValue.Remaining(kv.Value.Lo, so), Hi = StoreOfValue.Remaining(kv.Value.Hi, so),
            });
        }

        var assets = new List<(Asset a, string? baseType, string? liquidity, string? icon, string? uniqueKey)>
        {
            (new Asset(divineKey, AssetKind.Currency, divId, Unit.Orb, "Currency", 1, true, true, null, false, new Dictionary<int, AssetPrior>()),
                null, Loc.T("the numeraire", "мера стоимости"), null, null),
        };
        foreach (var c in currency.Where(c => c.ItemId is { } id && id != divId))
        {
            var id = c.ItemId!.Value;
            var vol = store?.Live.TryGetValue(id, out var r) == true ? r.Vol24hDiv : (double?)null;
            assets.Add((new Asset($"c:{id}", AssetKind.Currency, id, c.Name, c.Group, c.ValueDiv, store?.Liquid(id) ?? false,
                id == divineId || id == exId || id == chaosId, null, staleItems.Contains(id), Moves(id)),
                null, vol is { } v ? Loc.T($"{v:0} {Unit.Short}/day traded", $"{v:0} {Unit.Short}/день оборот") : null, null, null));
        }
        // Uniques: one row per (name, base); corrupted variants are priced separately and never drop, so they are left out.
        foreach (var g in uniques.Where(x => !x.c.Corrupted).GroupBy(x => UniqueKey(x.c.Name, x.c.BaseType)))
        {
            var (c, key) = g.MaxBy(x => x.c.Listings ?? 0);
            var listings = c.Listings ?? 0;
            assets.Add((new Asset(g.Key, AssetKind.Unique, null, c.Name, c.Group, c.ValueDiv, listings >= UniqueLiquidListings, false,
                Loot.UniqueSuspect(c.Listings, c.ValueDiv, Unit.PerDiv(rates)), staleUniques.Contains(c.Name.ToLowerInvariant()),
                uniMoves.GetValueOrDefault((c.Name.ToLowerInvariant(), (c.BaseType ?? "").ToLowerInvariant())) ?? []),
                c.BaseType, Loc.T($"{listings} listings", $"{listings} {Loc.Plural(listings, "лот", "лота", "лотов")}"), c.Icon, key));
        }
        // Uniques with history but no price at this league day (endgame chase items before launch): listed, so they can be
        // looked up and compared; their verdict is "check".
        var seen = assets.Select(x => x.a.Key.ToLowerInvariant()).ToHashSet();
        await using (var c = await db.OpenAsync(ct))
            foreach (var (name, baseType, category, icon) in await c.QueryAsync<(string, string, string, string?)>(new CommandDefinition(
                         "SELECT name, base_type, category, icon FROM scout_unique", cancellationToken: ct)))
            {
                var key = UniqueKey(name, baseType);
                if (!seen.Add(key.ToLowerInvariant())) continue;
                assets.Add((new Asset(key, AssetKind.Unique, null, name, category, null, false, false, null, staleUniques.Contains(name.ToLowerInvariant()),
                    uniMoves.GetValueOrDefault((name.ToLowerInvariant(), baseType.ToLowerInvariant())) ?? []), baseType, Loc.T("no price yet", "цены пока нет"), icon, null));
            }
        foreach (var b in NonUnique.Bases)
            assets.Add((new Asset($"b:{b.BaseType}|{b.MinItemLevel}", AssetKind.Base, null, b.BaseType, b.ItemClass, null, false, false, null, false,
                BaseLifecycle.From(b.ItemClass, from.Index, exId is { } xid ? curMoves.GetValueOrDefault(xid) : null, divineId is { } did ? curMoves.GetValueOrDefault(did) : null), (b.Verdict, Loc.T($"{(b.MinItemLevel is { } m ? $"Item level {m}+: " : "")}{b.Why}. No price feed for bases: check the trade site. Confidence {b.Confidence}.",
                    $"{(b.MinItemLevel is { } rm ? $"Уровень предмета {rm}+: " : "")}{NonUnique.Tr(b.Why)}. Цен на базы нет: проверьте сайт торговли. Уверенность: {NonUnique.ConfidenceText(b.Confidence)}."))),
                b.BaseType, null, null, null));

        var rules = ctx.Rules;
        var minSellDiv = Unit.FromEx(ctx.Profile.LootMinEx, rates);
        var storeName = storeKey is null ? null : assets.FirstOrDefault(x => x.a.Key == storeKey).a?.Name;
        var input = new DecideInput(from.Index, target.Index, divVsBasket, minSellDiv, exPerDiv, divineKey, storeKey, rules, storeName, rates.ChaosPerDiv);
        var extra = assets.ToDictionary(x => x.a.Key);
        var decisions = Decide.Run(assets.Select(x => x.a), input);
        // The patch note travels as its own field (the Hold and Today rows do the same); the reason stays clean because
        // Find and Loot reuse it next to their own caveat banners.
        var itemCaveats = caveats.Where(c => c.ItemId is not null).ToLookup(c => c.ItemId!.Value);
        var uniqueCaveats = caveats.Where(c => c.UniqueName is not null).ToLookup(c => c.UniqueName!.ToLowerInvariant());
        string? PatchNote(Asset a)
        {
            var cs = a.ItemId is { } cid ? itemCaveats[cid] : a.Kind == AssetKind.Unique ? uniqueCaveats[a.Name.ToLowerInvariant()] : [];
            return cs.Any() ? string.Join(" ", cs.Select(Caveats.Text)) : null;
        }
        var rows = decisions.Select(d =>
        {
            var x = extra[d.Asset.Key];
            static double? F(double? v) => v is { } y && double.IsFinite(y) ? y : null;
            double? qty = d.Asset.ItemId is { } iid && held.TryGetValue(iid, out var q) ? q : null;
            double? power = d.Asset.ItemId is { } pid && storeRows.TryGetValue(pid, out var sr) && double.IsFinite(sr.VsBasket) ? sr.VsBasket : d.VsBasket;
            return new DecideRowDto(d.Asset.Key, d.Asset.Kind.ToString().ToLowerInvariant(), d.Asset.ItemId, d.Asset.Name, x.baseType, d.Asset.Group,
                F(d.Asset.PriceDiv), d.Asset.PriceDiv is { } pd ? Unit.Other(pd, rates) : null, d.Decision.ToString(), Decide.Label(d.Decision), d.Reason,
                F(d.ToHorizon?.Median), F(d.ToHorizon?.Lo), F(d.ToHorizon?.Hi), d.ToHorizon?.N, d.ToHorizon?.Agree, F(power),
                d.SellPhase is { } sp ? Lifecycle.Phases[sp].Label : null, d.Asset.Liquid, x.liquidity, qty, qty * d.Asset.PriceDiv,
                d.Asset.Suspect, x.icon, x.uniqueKey,
                F(d.Outlook?.Expected), F(d.Outlook?.Net), F(d.Outlook?.WorstNet), d.Outlook?.Confidence,
                d.Asset.ItemId is { } vid && store?.Live.TryGetValue(vid, out var lr) == true ? lr.Vol24hDiv : null, PatchNote(d.Asset));
        }).ToList();
        var counts = rows.GroupBy(r => (r.Decision, r.Label)).Select(g => new DecideCountDto(g.Key.Decision, g.Key.Label, g.Count())).ToList();
        var span = $"{from.Label} → {target.Label}" + (horizon is null ? "" : Loc.T($" (your horizon: {horizon.Label})", $" (ваш горизонт: {horizon.Label})"));
        var summary = divVsBasket is { } dv
            ? Loc.T($"Over {span}, {Unit.Plural} usually {(dv < 0 ? "lose" : "gain")} {Math.Abs(dv):P0} of purchasing power. Every row is measured the same way, so you can compare anything with anything.",
                $"За период {span} {Unit.One} обычно {(dv < 0 ? "теряет" : "прибавляет")} {Math.Abs(dv):P0} покупательной способности. Каждая строка измерена одинаково, так что сравнивать можно что угодно с чем угодно.")
            : Loc.T($"Over {span}. Purchasing power of {Unit.Plural} unknown for this span (too little history).",
                $"Период {span}. Покупательная способность {Unit.One} за этот период неизвестна (слишком мало истории).");
        var dto = new DecideDto(ctx.Dto, from.Label, target.Label, horizon?.Label, divVsBasket, minSellDiv, exPerDiv, priceLeague, basis, summary, counts, rows,
            NonUnique.Rules.Select(r => new LootRuleDto(NonUnique.Tr(r.AppliesTo), NonUnique.Tr(r.Rule), Decide.Label(r.Verdict), r.Confidence, r.Source)).ToList(),
            ctx.Dto.Thresholds, ctx.Dto.Defaults, rates.ChaosPerDiv);
        return new DecideResult(dto, decisions, ctx, store);
    }

    // ---- Compare: purchasing power by league age ----

    public const int MaxCompare = 8;

    /// <summary>
    /// For each asset: its typical price in Divines per lifecycle phase (median over past leagues), and the same as an
    /// index of purchasing power (100 at the first phase it has a price), using the Divine's own change against a basket of
    /// everything traded. The Divine's line is that change itself.
    /// </summary>
    public async Task<CompareDto> CompareAsync(int? user, IReadOnlyList<string> keys, CancellationToken ct)
    {
        var ctx = await ContextAsync(user, ct);
        var hardcore = ctx.Hardcore;
        int? divId = await YardstickIdAsync(ct), divineId = await DivineIdAsync(ct), exId = await ExaltedIdAsync(ct), chaosId = await ChaosIdAsync(ct);
        var phases = Lifecycle.Phases;
        await using var c = await db.OpenAsync(ct);

        // Divine purchasing power per phase, from phase 0, through the store-of-value basket.
        var values = (await c.QueryAsync<(int league, int item, short phase, double pd, double pe, double vol, int hours, string? suspect)>(new CommandDefinition("""
            SELECT v.league_id, v.item_id, v.phase, v.price_div, v.price_ex, v.vol_div, v.hours_traded, v.suspect
            FROM lifecycle_value v JOIN league l ON l.id = v.league_id WHERE l.hardcore = @hardcore
            """, new { hardcore }, cancellationToken: ct))).ToList();
        var leagues = values.GroupBy(r => r.league).Select(g => (IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>>)g.GroupBy(r => r.item)
            .ToDictionary(x => x.Key, x => (IReadOnlyList<PhaseValue>)x.Select(r => new PhaseValue(r.phase, r.pd, r.pe, r.vol, r.hours, r.suspect)).ToList())).ToList();
        var power = new double?[phases.Count];
        power[0] = 1;
        if (divId is { } yard && divineId is { } d && exId is { } e && chaosId is { } ch)
            for (var k = 1; k < phases.Count; k++)
            {
                var row = StoreOfValue.Compare(leagues, 0, k, d, e, ch).Rows.FirstOrDefault(r => r.ItemId == yard);
                power[k] = row is { VsBasket: var vb } && double.IsFinite(vb) ? 1 + vb : null;
            }

        var series = new List<CompareSeriesDto>();
        var names = await ItemNamesAsync(ct);
        foreach (var key in keys.Distinct().Take(MaxCompare))
        {
            var prices = new double?[phases.Count];
            var n = new int[phases.Count];
            string name;
            if (key.StartsWith("c:", StringComparison.Ordinal) && int.TryParse(key[2..], out var id))
            {
                name = names.TryGetValue(id, out var nm) ? nm.Name : $"#{id}";
                if (id == divId) { for (var k = 0; k < phases.Count; k++) { prices[k] = 1; n[k] = leagues.Count; } }
                else
                    foreach (var r in await c.QueryAsync<(short phase, double div, short n)>(new CommandDefinition($"""
                        SELECT phase, median_{Unit.Current}, n FROM lifecycle_agg WHERE hardcore = @hardcore AND item_id = @id
                        """, new { hardcore, id }, cancellationToken: ct)))
                    { prices[r.phase] = r.div; n[r.phase] = r.n; }
            }
            else if (key.StartsWith("u:", StringComparison.Ordinal) && key.IndexOf('|') is var bar and > 2)
            {
                name = key[2..bar];
                var baseType = key[(bar + 1)..];
                var days = await c.QueryAsync<(int league, double age, double div)>(new CommandDefinition($"""
                    SELECT d.league_id, (d.day - coalesce(l.start_utc, l.first_hour)::date)::float8 + 0.5, d.avg_{Unit.Current}
                    FROM scout_unique_day d JOIN scout_unique s ON s.scout_id = d.scout_id JOIN league l ON l.id = d.league_id
                    WHERE lower(s.name) = lower(@name) AND lower(s.base_type) = lower(@baseType) AND l.hardcore = @hardcore
                      AND d.avg_div IS NOT NULL AND d.listings >= @min
                    """, new { name, baseType, hardcore, min = Ledger.Ingest.Scout.ScoutSync.MinListings }, cancellationToken: ct));
                foreach (var p in phases)
                {
                    var perLeague = days.Where(x => p.Contains(x.age)).GroupBy(x => x.league)
                        .Select(g => Indicators.Median([.. g.Select(x => x.div)])).ToList();
                    if (perLeague.Count == 0) continue;
                    prices[p.Index] = Indicators.Median([.. perLeague]);
                    n[p.Index] = perLeague.Count;
                }
            }
            else continue;

            var idx = new double?[phases.Count];
            double? baseVal = null;
            for (var k = 0; k < phases.Count; k++)
            {
                if (prices[k] is not { } pk || power[k] is not { } pw) continue;
                var v = pk * pw;
                baseVal ??= v;
                idx[k] = 100 * v / baseVal.Value;
            }
            series.Add(new CompareSeriesDto(key, name, prices, idx, n));
        }
        return new CompareDto(phases.Select(p => p.Label).ToList(), phases.Select(p => p.ToDay is { } to ? (p.FromDay + to) / 2.0 : p.FromDay + 30.0).ToList(), power.Select(p => p * 100).ToList(), series,
            Loc.T("Typical price per phase is the median over past leagues (uniques: poe2scout asking prices). Purchasing power = price in " + Unit.Plural + " × " +
            "their own change against a volume-weighted basket of everything traded on the exchange, 100 at the first phase with a price. " +
            "Different phases can rest on different leagues; few leagues, so read the shape, not the decimals.",
                "Типичная цена в фазе — медиана по прошлым лигам (уникальные: запрашиваемые цены poe2scout). Покупательная способность = цена в " + Unit.One + " × " +
                "собственное изменение " + Unit.One + " относительно взвешенной по объёму корзины всего, что торгуется на бирже; 100 в первой фазе с ценой. " +
                "Разные фазы могут опираться на разные лиги; лиг мало, так что смотрите на форму, а не на десятые доли."));
    }
}
