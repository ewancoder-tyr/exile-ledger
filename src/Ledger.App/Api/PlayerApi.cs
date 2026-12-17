using System.Text.Json.Nodes;
using Dapper;
using Ledger.Core;
using Ledger.Core.Analytics;
using Ledger.Data;

namespace Ledger.App.Api;

/// <summary>
/// The player-facing endpoints: context (league, day, horizon), profile, holdings, Today, loot advice, price check,
/// loot-filter generation and the unique-item economy. Reads precomputed tables and snapshots only.
/// </summary>
public sealed partial class PlayerApi(Db db, Queries queries, PlayerRepository player, TimeProvider time, IConfiguration config, CaveatRepository caveatRepo,
    IHttpContextAccessor http, Ledger.Ingest.GameData.ModTierStore modTiers, RelatedCatalog related)
{
    private static long Unix(DateTime d) => new DateTimeOffset(DateTime.SpecifyKind(d, DateTimeKind.Utc)).ToUnixTimeSeconds();
    private double NowUnix => time.GetUtcNow().ToUnixTimeSeconds();

    /// <summary>Resolved context and what the advice should run against.</summary>
    /// <param name="From">Lifecycle phase the span starts at: now, or the context bar's "from".</param>
    /// <param name="To">Phase the span ends at: the phase of the player's horizon, or the context bar's "to"; null when the
    /// horizon falls inside the current phase (no measured move that short).</param>
    /// <param name="Rules">The verdict thresholds in force (profile, with the context bar's overrides).</param>
    public sealed record Ctx(ContextDto Dto, PlayerProfile Profile, int? AdviceLeagueId, bool Launch, double AgeDays, int From, int? To, DecideRules Rules)
    {
        /// <summary>The span's end, or the next phase when the horizon is inside the current one.</summary>
        public int ToOrNext => To ?? Math.Min(From + 1, Lifecycle.Phases.Count - 1);
        public bool Hardcore => Dto.League?.Hardcore ?? false;
        public Phase FromPhase => Lifecycle.Phases[From];
    }

    /// <summary>The profile a user starts with: defaults plus the next league from config (Ledger:NextLeague).</summary>
    public PlayerProfile DefaultProfile => PlayerProfile.Default with
    {
        PlannedLeagueName = config["Ledger:NextLeague:Name"] is { Length: > 0 } n ? n : null,
        PlannedStartUtc = DateTime.TryParse(config["Ledger:NextLeague:StartUtc"], System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal, out var d) ? d : null,
    };

    /// <summary>The context bar's league, span and rule overrides of the current request (none outside a request).</summary>
    private ViewQuery View => ViewQuery.Parse(http.HttpContext?.Request.Query);

    /// <param name="user">The signed-in user, or null for an anonymous visitor (default profile).</param>
    public async Task<Ctx> ContextAsync(int? user, CancellationToken ct)
    {
        var (saved, updated) = user is { } u ? await player.ProfileAsync(u, ct) : (null, null);
        return await ContextForAsync(saved ?? DefaultProfile, updated, ct, View);
    }

    private async Task<Ctx> ContextForAsync(PlayerProfile profile, DateTime? updated, CancellationToken ct, ViewQuery? view = null)
    {
        view ??= ViewQuery.None;
        var leagues = await queries.LeaguesAsync(ct);
        var now = NowUnix;
        var saved = profile;
        // The context bar's league wins over the profile's for this request; the sell bar and rules likewise.
        if (view.League is { } pick && leagues.FirstOrDefault(l => l.Id == pick) is { } picked) profile = profile with { League = picked.Name };
        var rules = view.Apply(profile.EffectiveRules);
        profile = profile with { Rules = rules, LootMinEx = view.MinSellEx is { } ms ? Math.Max(0, ms) : profile.LootMinEx };
        LeagueDto? league = profile.League is { } name
            ? leagues.FirstOrDefault(l => string.Equals(l.Name, name, StringComparison.OrdinalIgnoreCase))
            : null;
        var pending = false;
        long? start = null;
        if (league is null && profile.PlannedStartUtc is { } planned)
        {
            var ps = Unix(planned);
            // The planned league counts as "in the data" once a softcore non-permanent league starts around then.
            var arrived = leagues.Where(l => !l.Hardcore && l.Kind is "challenge" or "event" && l.Start >= ps - 2 * 86400).MaxBy(l => l.Start);
            if (arrived is not null && profile.League is null) league = arrived;
            else { pending = true; start = ps; }
        }

        int? adviceLeagueId;
        string leagueName;
        double ageDays;
        if (pending)
        {
            // Before the planned league exists: launch view, priced from the current default league.
            adviceLeagueId = leagues.FirstOrDefault(l => l.IsDefault)?.Id;
            leagueName = profile.PlannedLeagueName ?? Loc.T("planned league", "запланированная лига");
            ageDays = (now - start!.Value) / 86400.0;
        }
        else
        {
            league ??= leagues.FirstOrDefault(l => l.IsDefault);
            adviceLeagueId = league?.Id;
            start = league?.Start;
            leagueName = league?.Name ?? Loc.T("no league", "нет лиги");
            ageDays = start is null ? 0 : Math.Max(0, (now - start.Value) / 86400.0);
        }

        double? endDay = !pending && league?.End is { } e && start is { } s0 ? (e - s0) / 86400.0 : null;
        var horizon = Horizons.Next(profile, Math.Max(0, ageDays), endDay);
        var phase = Lifecycle.PhaseOf(Math.Max(0, ageDays));
        // The span every number is measured over: now → the horizon's phase, unless the context bar picks another one.
        var from = view.From ?? phase.Index;
        int? to = view.To ?? (view.From is not null ? Math.Min(from + 1, Lifecycle.Phases.Count - 1) : Horizons.TargetPhase(Math.Max(0, ageDays), horizon));
        if (to <= from) to = null;
        var spanLabel = to is { } t
            ? $"{Lifecycle.Phases[from].Label} → {Lifecycle.Phases[t].Label}"
            : Loc.T($"{Lifecycle.Phases[from].Label} (horizon inside this phase)", $"{Lifecycle.Phases[from].Label} (горизонт внутри этой фазы)");
        var exPerDiv = adviceLeagueId is { } id ? await queries.LatestIndexPublicAsync(id, "div_ex", ct) : null;
        var chaosPerDiv = adviceLeagueId is { } cid ? await queries.LatestIndexPublicAsync(cid, "chaos_div", ct) : null;
        var d0 = DecideRules.Default;
        var dto = new ContextDto(ProfileMapping.ToDto(saved, updated), pending ? null : league, leagueName, pending, start, ageDays,
            ageDays < 0 ? Loc.T($"starts in {-ageDays:F1} days", $"начнётся через {-ageDays:F1} д") : phase.Label, horizon?.Label, horizon?.Day, exPerDiv,
            pending ? null : league?.LastHour, (long)now,
            adviceLeagueId, from, to, spanLabel, view.HasSpan,
            new DecideThresholdsDto(profile.LootMinEx, rules.MinLeagues, rules.MinAgree, rules.HoldMove, rules.FallMove, rules.MinVolDiv),
            new DecideThresholdsDto(saved.LootMinEx, d0.MinLeagues, d0.MinAgree, d0.HoldMove, d0.FallMove, d0.MinVolDiv),
            Lifecycle.Phases.Select(p => new PhaseDto(p.Index, p.Label, p.FromDay, p.ToDay)).ToList(),
            view.League is not null, Unit.Current, Unit.PerDiv(new Rates(exPerDiv, chaosPerDiv)), chaosPerDiv);
        return new Ctx(dto, profile, adviceLeagueId, pending, ageDays, from, to, rules);
    }

    // ---- Profile ----

    public async Task<ProfileDto> ProfileAsync(int user, CancellationToken ct)
    {
        var (p, u) = await player.ProfileAsync(user, ct);
        return ProfileMapping.ToDto(p ?? DefaultProfile, u);
    }

    public async Task<string?> SaveProfileAsync(int user, ProfileDto dto, CancellationToken ct)
    {
        var (p, error) = ProfileMapping.FromDto(dto);
        if (p is null) return error;
        await player.SaveProfileAsync(user, p, ct);
        return null;
    }

    // ---- Holdings ----

    private async Task<Dictionary<int, (string Name, string Category)>> ItemNamesAsync(CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        var rows = await c.QueryAsync<(int id, string path, string? name, string category)>(new CommandDefinition(
            "SELECT id, path, name, category FROM item", cancellationToken: ct));
        return rows.ToDictionary(r => r.id, r =>
        {
            var p = new ItemPath(r.path);
            return (r.name ?? Anchors.NameOf(p) ?? p.Humanized, r.category);
        });
    }

    public async Task<IReadOnlyList<ItemNameDto>> ItemNamesListAsync(CancellationToken ct) =>
        (await ItemNamesAsync(ct)).Select(kv => new ItemNameDto(kv.Key, kv.Value.Name, kv.Value.Category)).OrderBy(x => x.Name).ToList();

    public async Task<HoldingsDto> HoldingsAsync(int user, CancellationToken ct)
    {
        var ctx = await ContextAsync(user, ct);
        var names = await ItemNamesAsync(ct);
        var prices = ctx.AdviceLeagueId is { } id ? (await queries.ItemsAsync(id, 24 * 7, ct)).ToDictionary(r => r.ItemId) : [];
        var divId = await YardstickIdAsync(ct);
        var items = (await player.HoldingsAsync(user, ct)).Select(h =>
        {
            var (name, cat) = names.GetValueOrDefault(h.ItemId, ($"#{h.ItemId}", "?"));
            double? price = h.ItemId == divId ? 1 : prices.TryGetValue(h.ItemId, out var r) ? r.PriceDiv : null;
            return new HoldingDto(h.ItemId, name, cat, h.Qty, price, price * h.Qty, Unix(h.UpdatedAt));
        }).OrderByDescending(h => h.ValueDiv ?? 0).ToList();
        var wealth = items.Sum(i => i.ValueDiv ?? 0);
        return new HoldingsDto(items, wealth, ctx.Dto.ExPerDiv is not null ? Unit.Other(wealth, ctx.Dto.Rates()) : null, items.Count == 0 ? null : items.Min(i => i.UpdatedAt));
    }

    public async Task<ParseResultDto> ParseAsync(string text, CancellationToken ct)
    {
        var names = await ItemNamesAsync(ct);
        var r = HoldingsParser.Parse(text, names.Select(kv => (kv.Key, kv.Value.Name)).ToList());
        return new ParseResultDto(r.Items.Select(i => new ParsedHoldingDto(i.ItemId, i.Name, i.Qty, i.Source)).ToList(), r.Unknown);
    }

    public async Task<string?> SaveHoldingsAsync(int user, SaveHoldingsDto dto, CancellationToken ct)
    {
        var names = await ItemNamesAsync(ct);
        if (dto.Items.FirstOrDefault(i => !names.ContainsKey(i.ItemId)) is { } bad) return Loc.T($"unknown item id {bad.ItemId}", $"неизвестный id предмета {bad.ItemId}");
        if (dto.Items.Any(i => i.Qty < 0 || !double.IsFinite(i.Qty))) return Loc.T("quantities must be ≥ 0", "количество должно быть ≥ 0");
        await player.SaveHoldingsAsync(user, dto.Items.Select(i => (i.ItemId, i.Qty)), dto.Replace, ct);
        return null;
    }

    /// <summary>The item everything is measured against: the Divine, or the Exalted Orb in the Exalt view.</summary>
    private Task<int?> YardstickIdAsync(CancellationToken ct) => Unit.IsEx ? ExaltedIdAsync(ct) : Unit.IsChaos ? ChaosIdAsync(ct) : DivineIdAsync(ct);

    private async Task<int?> DivineIdAsync(CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<int?>(new CommandDefinition("SELECT id FROM item WHERE path = @p", new { p = Anchors.Divine.Value }, cancellationToken: ct));
    }

    private async Task<int?> ExaltedIdAsync(CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<int?>(new CommandDefinition("SELECT id FROM item WHERE path = @p", new { p = Anchors.Exalted.Value }, cancellationToken: ct));
    }

    // ---- Today ----

    public async Task<TodayDto> TodayAsync(int user, CancellationToken ct)
    {
        var ctx = await ContextAsync(user, ct);
        var names = await ItemNamesAsync(ct);
        var holdingsRows = await player.HoldingsAsync(user, ct);
        var holdings = holdingsRows.Select(h => new Holding(h.ItemId, h.Qty)).ToList();
        var notes = new List<string>();
        if (ctx.Dto.Pending)
            notes.Add(ctx.AgeDays < 0
                ? Loc.T($"{ctx.Dto.LeagueName} has not started yet ({-ctx.AgeDays:F1} days to go). Until it does, everything below comes from past PoE2 leagues: how prices moved from their first day to your horizon. That is what to expect, and do, at launch.",
                    $"{ctx.Dto.LeagueName} ещё не началась (осталось {-ctx.AgeDays:F1} д). До старта всё ниже взято из прошлых лиг PoE2: как цены менялись с первого дня до вашего горизонта. Этого и стоит ждать на старте, так и действуйте.")
                : Loc.T($"{ctx.Dto.LeagueName} should have started, but the exchange data does not show it yet (the history is at least an hour behind).",
                    $"{ctx.Dto.LeagueName} уже должна была начаться, но в данных биржи её пока нет (история отстаёт минимум на час)."));
        if (holdingsRows.Count > 0 && Unix(holdingsRows.Min(h => h.UpdatedAt)) < NowUnix - 3 * 86400)
            notes.Add(Loc.T("Your holdings are more than 3 days old: update them on the Stash page for sizes you can trust.",
                "Вашим запасам больше 3 дней: обновите их на странице «Тайник», чтобы объёмы были точными."));

        if (ctx.AdviceLeagueId is null)
            return new TodayDto(ctx.Dto, Loc.T("No league data.", "Нет данных лиги."), [], 0, null, holdings.Count, null, [], [], [], notes);

        // Today is Decide sized to the stash: the same verdicts, the same Expected, the same span and rules, so the two
        // pages can never disagree. Buys are Decide's "Buy" rows, sells its "Sell now" rows, ranked by Expected.
        var decide = await DecideCoreAsync(user, ct);
        var live = decide.Store?.Live ?? [];
        var market = live.Values.ToDictionary(r => r.ItemId, r => new MarketQuote(r.ItemId, r.Name, r.PriceDiv, r.Vol24hItem * r.PriceDiv));
        var divId = await DivineIdAsync(ct) ?? -1;
        var exId = await ExaltedIdAsync(ct);
        var chaosId = await ChaosIdAsync(ct);
        var span = decide.Dto.From + " → " + decide.Dto.To;
        AdvicePick Pick(AssetDecision d, AdviceSide side)
        {
            var p = d.ToHorizon!;
            var o = d.Outlook!;
            var text = Loc.T($"{p.Median:+0%;-0%} median from {decide.Dto.From} to {decide.Dto.To}; {Math.Round(p.Agree * p.N)}/{p.N} leagues agree; " +
                       $"worst..best {p.Lo:+0%;-0%}..{p.Hi:+0%;-0%}; expected {o.Expected:+0%;-0%} after allowing for few or disagreeing leagues and costs",
                $"медиана {p.Median:+0%;-0%} от фазы «{decide.Dto.From}» до «{decide.Dto.To}»; согласны {Math.Round(p.Agree * p.N)}/{p.N} лиг; " +
                       $"худшая..лучшая {p.Lo:+0%;-0%}..{p.Hi:+0%;-0%}; ожидаемое {o.Expected:+0%;-0%} с поправкой на малое число лиг, их разногласие и издержки");
            return new AdvicePick(d.Asset.ItemId!.Value, d.Asset.Name, side, Outlook.ShrunkLog(p.Median, p.N, p.Agree), d.Reason, p.Median, span,
                [new AdviceFactor(Loc.T("Past leagues", "Прошлые лиги"), Outlook.ShrunkLog(p.Median, p.N, p.Agree), text)], o.Expected);
        }
        bool Exchange(AssetDecision d) => d.Asset.Kind == AssetKind.Currency && d.Asset.ItemId is not null && d.ToHorizon is not null && d.Outlook is not null;
        var buy = decide.Decisions.Where(d => d.Decision == Decision.Buy && Exchange(d) && !d.Asset.Anchor).Select(d => Pick(d, AdviceSide.Buy)).ToList();
        var sell = decide.Decisions.Where(d => d.Decision == Decision.SellNow && Exchange(d) && !d.Asset.Anchor).Select(d => Pick(d, AdviceSide.Sell)).ToList();
        var currency = decide.Decisions.Where(d => Exchange(d) && (d.Asset.ItemId == divId || d.Asset.ItemId == exId || d.Asset.ItemId == chaosId))
            .Select(d => Pick(d, d.Decision == Decision.SellNow || d.Outlook!.Expected < 0 ? AdviceSide.Sell : AdviceSide.Buy)).ToList();
        // In launch mode there are no live prices (market is empty), so no actions come out; wealth still counts Divines.
        var (hold, holdVerdict) = await HoldTargetAsync(ctx, ct);
        var plan = Today.Plan(ctx.Profile, buy, sell, currency, ctx.Launch ? [] : market, holdings, divId, exId, ctx.Dto.ExPerDiv ?? 0, hold, chaosId);
        // The page shows its own burn banner; the plan's wording would repeat it.
        notes.AddRange(plan.Notes.Where(n => !(ctx.Launch && n == Today.EnterHoldingsNote) && n != Today.BurnNote));
        string Cat(int id) => names.TryGetValue(id, out var n) ? n.Category : "?";
        var basisLeagues = await PastLeagueNamesAsync(ctx.Hardcore, ct);
        var basis = Loc.T($"Past leagues, {span}", $"Прошлые лиги, {span}")
                    + (ctx.Dto.Horizon is { } h && !ctx.Dto.CustomSpan ? Loc.T($" (the phase of your horizon: {h})", $" (фаза вашего горизонта: {h})") : "");
        var accuracy = await queries.AccuracyAsync("currency", ctx.From, ctx.ToOrNext, ct);
        AdvicePickDto Dto(AdvicePick p) => new(p.ItemId, p.Name, Cat(p.ItemId), p.Score, p.Headline, p.Expected ?? p.ExpectedMedian, p.Horizon,
            live.TryGetValue(p.ItemId, out var r) ? r.PriceDiv : null, live.TryGetValue(p.ItemId, out var r2) ? Unit.Other(r2.PriceDiv, ctx.Dto.Rates()) : null,
            live.TryGetValue(p.ItemId, out var r3) ? r3.Vol24hDiv : 0, p.Factors.Select(f => new AdviceFactorDto(f.Name, f.Contribution, f.Text)).ToList());
        return new TodayDto(ctx.Dto, basis, basisLeagues, plan.WealthDiv, ctx.Dto.ExPerDiv is not null ? Unit.Other(plan.WealthDiv, ctx.Dto.Rates()) : null, plan.HoldingsCount,
            holdingsRows.Count == 0 ? null : Unix(holdingsRows.Max(h => h.UpdatedAt)),
            currency.Select(Dto).ToList(),
            plan.Actions.Select(a => new TodayActionDto(a.Kind.ToString().ToLowerInvariant(), a.ItemId, a.Name, Cat(a.ItemId), a.Qty, a.PriceDiv,
                a.ValueDiv, a.ExpectedGainDiv, a.ExpectedMove, a.Horizon, a.Instruction, a.SkipIf, a.Why,
                a.Factors.Select(f => new AdviceFactorDto(f.Name, f.Contribution, f.Text)).ToList())).ToList(),
            plan.Watch.Select(w => new WatchDto(w.ItemId, w.Name, Cat(w.ItemId), w.Side.ToString().ToLowerInvariant(), w.ExpectedMove, w.Horizon, w.Why)).ToList(),
            notes, accuracy, holdVerdict);
    }

    private async Task<IReadOnlyList<string>> PastLeagueNamesAsync(bool hardcore, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<string>(new CommandDefinition("""
            SELECT l.name FROM league l WHERE l.hardcore = @hardcore AND EXISTS (SELECT 1 FROM lifecycle_value v WHERE v.league_id = l.id)
            ORDER BY l.first_hour
            """, new { hardcore }, cancellationToken: ct))).ToList();
    }

    // ---- Patch caveats ----

    public async Task<IReadOnlyList<CaveatDto>> CaveatsAsync(CancellationToken ct)
    {
        var names = await ItemNamesAsync(ct);
        return (await caveatRepo.ActiveAsync(ct)).Select(c => new CaveatDto(c.Id, c.ItemId,
            c.ItemId is { } id && names.TryGetValue(id, out var n) ? n.Name : null, c.UniqueName,
            c.Effect.ToString().ToLowerInvariant(), c.LocalNote, c.Source, c.Url, c.Patch, !Caveats.DropsHistory(c.Effect))).ToList();
    }

    // ---- Where to keep wealth: Divine, Exalted, Chaos and everything else on one footing ----

    /// <summary>The where-to-hold comparison for a context, shared by the Store page and the Today plan.</summary>
    /// <param name="Priors">The shared priors (lifecycle_move) over the same span: the Expected every page shows comes from
    /// these, so this page and Decide agree; the comparison's own stricter per-league numbers are the detail.</param>
    private sealed record StoreCore(Phase From, Phase To, Horizon? Horizon, StoreComparison Cmp, StoreRow? Best, int DivId,
        Dictionary<int, (string Name, string Category)> Names, Dictionary<int, ItemRowDto> Live, ILookup<int, PatchCaveat> Caveats,
        Func<int, bool> Liquid, Dictionary<int, PriorDto> Priors)
    {
        /// <summary>The shared Expected of an item (moved-so-far adjusted like the comparison), or the comparison's own when
        /// the shared prior is missing.</summary>
        public double ExpectedOf(StoreRow r)
        {
            if (r.ItemId == DivId) return 0;
            if (!Priors.TryGetValue(r.ItemId, out var p)) return StoreOutlook(r).Expected;
            var m = r.MovedSoFar is { } so ? (Func<double, double>)(v => StoreOfValue.Remaining(v, so)) : v => v;
            return Outlook.From(m(p.Median), m(p.Lo), m(p.Hi), p.N, p.Agree).Expected;
        }
    }

    private async Task<StoreCore?> StoreCoreAsync(Ctx ctx, CancellationToken ct)
    {
        var horizon = ctx.Dto.Horizon is { } hl && ctx.Dto.HorizonDay is { } hd ? new Horizon(hd, hl) : null;
        var from = ctx.FromPhase;
        // A horizon inside the current phase has no measured span: compare to the next phase instead and say so.
        var to = Lifecycle.Phases[ctx.ToOrNext];
        var hardcore = ctx.Hardcore;
        var names = await ItemNamesAsync(ct);
        int? divId = await DivineIdAsync(ct), exId = await ExaltedIdAsync(ct), chaosId = await ChaosIdAsync(ct);
        if (divId is null || exId is null || chaosId is null || to.Index == from.Index) return null;
        var (yard, other, third) = Unit.Roles(divId.Value, exId.Value, chaosId.Value);

        List<(int league, int item, short phase, double pd, double pe, double vol, int hours, string? suspect, double pc)> rows;
        await using (var c = await db.OpenAsync(ct))
            rows = (await c.QueryAsync<(int, int, short, double, double, double, int, string?, double)>(new CommandDefinition("""
                SELECT v.league_id, v.item_id, v.phase, v.price_div, v.price_ex, v.vol_div, v.hours_traded, v.suspect, v.price_chaos
                FROM lifecycle_value v JOIN league l ON l.id = v.league_id
                WHERE l.hardcore = @hardcore AND v.phase IN (@f, @t)
                """, new { hardcore, f = (short)from.Index, t = (short)to.Index }, cancellationToken: ct))).ToList();
        var leagues = rows.GroupBy(r => r.league).Select(g => (IReadOnlyDictionary<int, IReadOnlyList<PhaseValue>>)g.GroupBy(r => r.item)
            .ToDictionary(x => x.Key, x => (IReadOnlyList<PhaseValue>)x.Select(r => new PhaseValue(r.phase, r.pd, r.pe, r.vol, r.hours, r.suspect, r.pc).InUnit()).ToList())).ToList();
        // Prices and anchors rotate into the unit's roles, so "vs Div" in the comparison is against holding the unit, "vs Ex"
        // against the other anchor and "vs Chaos" against the third (Divines in the Chaos view).
        var cmp = StoreOfValue.Compare(leagues, from.Index, to.Index, yard, other, third);

        // Liquidity is judged on the advice league (before launch: the current league, the best proxy there is). In the
        // player's own live league, count only what is left of the usual move from today's price.
        var live = ctx.AdviceLeagueId is { } lid ? (await queries.ItemsAsync(lid, 24 * 7, ct)).ToDictionary(r => r.ItemId) : [];
        if (!ctx.Dto.Pending && live.Count > 0 && ctx.Dto.Start is { } start && from.Index == Lifecycle.PhaseOf(Math.Max(0, ctx.AgeDays)).Index)
            cmp = StoreOfValue.AdjustForMoveSoFar(cmp, await MovedSoFarAsync(ctx.AdviceLeagueId!.Value, start, from, live, ctx.Dto.UnitPerDiv, ct));

        var caveats = (await caveatRepo.ActiveAsync(ct)).Where(cv => cv.ItemId is not null).ToLookup(cv => cv.ItemId!.Value);
        bool Liquid(int id) => id == yard || (live.TryGetValue(id, out var r) && r.Vol24hDiv >= ctx.Rules.MinVolDiv * ctx.Dto.UnitPerDiv);
        // An item whose history a patch made stale cannot be recommended on that history.
        var best = StoreOfValue.Best(cmp, id => Liquid(id) && !caveats[id].Any(cv => Caveats.DropsHistory(cv.Effect)), yard, ctx.Rules.MinAgree);
        var (priors, _, _) = await PriorsAsync(hardcore, from.Index, to.Index, ct);
        return new StoreCore(from, to, horizon, cmp, best, yard, names, live, caveats, Liquid, priors);
    }

    /// <summary>Per item: latest price against its median price since the current phase began (or the last 24 hours,
    /// when the phase is younger than a day), always in Divines: the move beyond the currency's own drift, which the anchors
    /// (left unadjusted) already carry in the Exalt view. Needs at least <see cref="StoreOfValue.MinHoursSoFar"/> traded hours.</summary>
    private async Task<Dictionary<int, double>> MovedSoFarAsync(int leagueId, long leagueStart, Phase phase, Dictionary<int, ItemRowDto> live, double perDiv, CancellationToken ct)
    {
        var phaseStart = DateTimeOffset.FromUnixTimeSeconds(leagueStart + phase.FromDay * 86400L).UtcDateTime;
        var dayAgo = time.GetUtcNow().UtcDateTime.AddHours(-24);
        var since = phaseStart < dayAgo ? phaseStart : dayAgo;
        await using var c = await db.OpenAsync(ct);
        var rows = await c.QueryAsync<(int item, double med, int hours)>(new CommandDefinition("""
            SELECT item_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY price_div), count(*)::int
            FROM price_hour WHERE league_id = @leagueId AND hour >= @since GROUP BY item_id
            """, new { leagueId, since }, cancellationToken: ct));
        return rows.Where(r => r.hours >= StoreOfValue.MinHoursSoFar && r.med > 0 && live.TryGetValue(r.item, out var l) && l.PriceDiv > 0)
            .ToDictionary(r => r.item, r => live[r.item].PriceDiv / perDiv / r.med - 1);
    }

    private static string StoreSpan(StoreCore s) =>
        $"{s.From.Label} → {s.To.Label}{(s.Horizon is null ? "" : Loc.T($", your horizon: {s.Horizon.Label}", $", ваш горизонт: {s.Horizon.Label}"))}";

    private static string StoreVerdict(StoreCore s)
    {
        var divRow = s.Cmp.Rows.FirstOrDefault(r => r.ItemId == s.DivId);
        var inflation = divRow is { VsBasket: var vb } && !double.IsNaN(vb)
            ? Loc.T($" {Unit.Plural} themselves usually {(vb < 0 ? "lose" : "gain")} {Math.Abs(vb):P0} of purchasing power over this span.",
                $" Сами {Unit.One} за этот период обычно {(vb < 0 ? "теряют" : "прибавляют")} {Math.Abs(vb):P0} покупательной способности.")
            : "";
        if (s.Best is not { } best || best.ItemId == s.DivId)
            return Loc.T($"Keep wealth in {Unit.Plural}: nothing liquid beat holding them by more than the {StoreOfValue.SwitchCost:P1} switching cost in most past leagues ({StoreSpan(s)}).{inflation}",
                $"Держите капитал в {Unit.One}: в большинстве прошлых лиг ничто ликвидное не обгоняло их больше, чем на стоимость перехода {StoreOfValue.SwitchCost:P1} ({StoreSpan(s)}).{inflation}");
        var moved = best.MovedSoFar is { } m && Math.Abs(m) >= 0.05
            ? Loc.T($" It is already {m:+0%;-0%} against its typical price for this phase, so only what is left of the usual move counts.",
                $" Он уже {m:+0%;-0%} к своей обычной цене в этой фазе, так что учитывается только остаток обычного движения.")
            : "";
        return Loc.T($"{s.Names[best.ItemId].Name} is the safest place for wealth over {StoreSpan(s)}: it beat holding {Unit.Plural} in every one of {best.N} past leagues, even the worst by {StoreOfValue.WorstNet(best):+0%;-0%} after costs (expected {s.ExpectedOf(best):+0%;-0%}).{moved}{inflation} A prior from few leagues, not a forecast: spread it, at most a fifth of your wealth per item.",
            $"{s.Names[best.ItemId].Name} — самое надёжное место для капитала на период {StoreSpan(s)}: он был лучше {Unit.One} во всех прошлых лигах ({best.N}), даже в худшей на {StoreOfValue.WorstNet(best):+0%;-0%} после издержек (ожидаемое {s.ExpectedOf(best):+0%;-0%}).{moved}{inflation} Это приор по немногим лигам, а не прогноз: распределяйте, не больше пятой части капитала в один предмет.");
    }

    public async Task<StoreDto> StoreAsync(int? user, CancellationToken ct)
    {
        var ctx = await ContextAsync(user, ct);
        var s = await StoreCoreAsync(ctx, ct);
        if (s is null)
        {
            var f = ctx.FromPhase;
            return new StoreDto(ctx.Dto, f.Label, f.Label, StoreOfValue.SwitchCost, 0, 0, null, Loc.T("Not enough history to compare.", "Недостаточно истории для сравнения."), []);
        }
        static double? N(double v) => double.IsNaN(v) || double.IsInfinity(v) ? null : v;
        StoreRowDto Dto(StoreRow r)
        {
            var (name, category) = s.Names.TryGetValue(r.ItemId, out var nm) ? nm : ($"#{r.ItemId}", "?");
            // The shared yardstick: the same Expected as Decide, Today and the screener show for this item and span.
            var o = r.ItemId == s.DivId ? Outlook.Divine(r.N) : StoreOutlook(r) with { Expected = s.ExpectedOf(r) };
            return new(r.ItemId, name, category,
                r.Anchor, N(r.VsDiv), N(r.VsEx), N(r.VsChaos), N(r.VsBasket), N(r.LoVsDiv), N(r.HiVsDiv), N(r.NetVsDiv), r.N, r.Agree,
                s.Live.TryGetValue(r.ItemId, out var lr) ? lr.Vol24hDiv : null, s.Liquid(r.ItemId), s.Best?.ItemId == r.ItemId,
                s.Caveats[r.ItemId].Any() ? string.Join(" ", s.Caveats[r.ItemId].Select(Caveats.Text)) : null, r.MovedSoFar,
                N(o.Expected), N(o.WorstNet), o.Confidence);
        }
        var list = s.Cmp.Rows.Where(r => r.Anchor || (r.N >= StoreOfValue.MinLeagues && s.Liquid(r.ItemId))).Select(Dto).ToList();
        return new StoreDto(ctx.Dto, s.From.Label, s.To.Label, StoreOfValue.SwitchCost, s.Cmp.BasketLeagues, s.Cmp.BasketItems,
            s.Best is null ? null : Dto(s.Best), StoreVerdict(s), list, await queries.AccuracyAsync("currency", s.From.Index, s.To.Index, ct));
    }

    /// <summary>A where-to-hold row on the shared yardstick. Its Agree counts leagues that beat Divines; the yardstick wants the
    /// share agreeing with the median's direction.</summary>
    internal static Outlook StoreOutlook(StoreRow r) =>
        Outlook.From(r.VsDiv, r.LoVsDiv, r.HiVsDiv, r.N, r.VsDiv >= 0 ? r.Agree : 1 - r.Agree);

    /// <summary>The where-to-hold answer as an input to the Today plan (null when it is the Divine) and its one-line verdict.</summary>
    private async Task<(HoldTarget? Target, string? Verdict)> HoldTargetAsync(Ctx ctx, CancellationToken ct)
    {
        var s = await StoreCoreAsync(ctx, ct);
        if (s is null) return (null, null);
        var verdict = StoreVerdict(s);
        if (s.Best is not { } b || b.ItemId == s.DivId || s.ExpectedOf(b) is not (> 0 and var expected)) return (null, verdict);
        return (new HoldTarget(b.ItemId, s.Names[b.ItemId].Name, expected, StoreOfValue.WorstNet(b), b.N, s.Horizon?.Label ?? s.To.Label, verdict), verdict);
    }

    private async Task<int?> ChaosIdAsync(CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<int?>(new CommandDefinition("SELECT id FROM item WHERE path = @p", new { p = Anchors.Chaos.Value }, cancellationToken: ct));
    }

    // ---- Priors per item to the player's horizon (screener, loot keep/sell-soon) ----

    /// <summary>Past-league moves of exchange items over the context's span (none when the horizon is inside the current phase).</summary>
    public async Task<(Dictionary<int, PriorDto> Priors, string? From, string? To)> PriorsAsync(bool hardcore, Ctx ctx, CancellationToken ct) =>
        ctx.To is { } target ? await PriorsAsync(hardcore, ctx.From, target, ct) : ([], null, null);

    private async Task<(Dictionary<int, PriorDto> Priors, string? From, string? To)> PriorsAsync(bool hardcore, int fromIndex, int toIndex, CancellationToken ct)
    {
        var from = Lifecycle.Phases[fromIndex];
        var to = Lifecycle.Phases[toIndex];
        await using var c = await db.OpenAsync(ct);
        var rows = await c.QueryAsync<(int item, double md, double lo, double hi, short n, float agree, short excluded)>(new CommandDefinition($"""
            SELECT item_id, {MoveCols()}, excluded FROM lifecycle_move
            WHERE hardcore = @hardcore AND from_phase = @f AND to_phase = @t
            """, new { hardcore, f = (short)from.Index, t = (short)to.Index }, cancellationToken: ct));
        var divId = await YardstickIdAsync(ct);
        return (rows.ToDictionary(r => r.item, r => PriorDto.Of(r.md, r.lo, r.hi, r.n, r.agree, r.excluded, from.Label, to.Label, r.item == divId)), from.Label, to.Label);
    }

    public async Task<ScreenerDto?> ScreenerAsync(int? user, int leagueId, CancellationToken ct)
    {
        var league = await queries.LeagueAsync(leagueId, ct);
        if (league is null) return null;
        var ctx = await ContextAsync(user, ct);
        // The same span as every other page (the context bar's, by default now → the player's horizon).
        var (priors, from, to) = await PriorsAsync(league.Hardcore, ctx, ct);
        var drop = await DropLevelsAsync(ct);
        var rows = (await queries.ItemsAsync(leagueId, 24 * 7, ct))
            .Select(r => new ScreenerRowDto(r, drop.GetValueOrDefault(r.ItemId), priors.GetValueOrDefault(r.ItemId))).ToList();
        var basis = from is null
            ? ctx.Dto.Horizon is null
                ? Loc.T("No horizon ahead: no lifecycle prior.", "Горизонта впереди нет: приора по фазам нет.")
                : Loc.T($"Horizon {ctx.Dto.Horizon} is inside the current phase: no lifecycle prior.", $"Горизонт {ctx.Dto.Horizon} внутри текущей фазы: приора по фазам нет.")
            : Loc.T($"Expected = past leagues' median move in {Unit.Short} from {from} to {to}, adjusted for how many leagues agree, after the {StoreOfValue.SwitchCost:P1} round trip.",
                $"Ожидаемое = медианное движение в {Unit.Short} в прошлых лигах от фазы «{from}» до «{to}» с поправкой на согласие лиг, после круга обмена {StoreOfValue.SwitchCost:P1}.");
        return new ScreenerDto(ctx.Dto.Horizon, basis, rows);
    }

    private async Task<Dictionary<int, int?>> DropLevelsAsync(CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<(int id, int? lvl)>(new CommandDefinition("SELECT id, drop_level FROM item", cancellationToken: ct)))
            .ToDictionary(x => x.id, x => x.lvl);
    }

    // ---- Unique items (poe.ninja listing prices, our own hourly history) ----

    private sealed record UniqueSnap(string Type, string ItemKey, string Name, string? BaseType, string? Category, double? PrimaryValue,
        string? PrimaryCcy, int? ListingCount, int? LevelRequired, string? Icon, string Raw, DateTime Ts);

    /// <summary>The league whose unique prices to use: the player's league if poe.ninja has it, else the newest snapshot's league.</summary>
    private async Task<string?> PriceLeagueAsync(string? preferred, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        if (preferred is not null && await c.ExecuteScalarAsync<bool>(new CommandDefinition(
                "SELECT EXISTS (SELECT 1 FROM ninja_item_snapshot WHERE league = @preferred AND ts > now() - interval '1 day')", new { preferred }, cancellationToken: ct)))
            return preferred;
        // poe.ninja lists the current challenge league first; we snapshot it first too.
        return await c.ExecuteScalarAsync<string?>(new CommandDefinition("""
            SELECT league FROM ninja_item_snapshot WHERE ts = (SELECT max(ts) FROM ninja_item_snapshot) AND league NOT ILIKE 'HC %' AND league NOT IN ('Standard', 'Hardcore')
            ORDER BY league LIMIT 1
            """, cancellationToken: ct));
    }

    private async Task<(List<UniqueSnap> Latest, DateTime? AsOf)> LatestUniquesAsync(string league, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        var rows = (await c.QueryAsync<UniqueSnap>(new CommandDefinition("""
            SELECT DISTINCT ON (type, item_key) type, item_key, name, base_type, category, primary_value, primary_ccy, listing_count,
                   level_required, icon, raw::text AS raw, ts
            FROM ninja_item_snapshot
            WHERE league = @league AND ts > (SELECT max(ts) FROM ninja_item_snapshot WHERE league = @league) - interval '6 hours'
            ORDER BY type, item_key, ts DESC
            """, new { league }, cancellationToken: ct))).ToList();
        return (rows, rows.Count == 0 ? null : rows.Max(r => r.Ts));
    }

    private async Task<(double exPerDiv, double chaosPerDiv)> RatesForAsync(string leagueName, double? fallbackExPerDiv, CancellationToken ct)
    {
        var l = (await queries.LeaguesAsync(ct)).FirstOrDefault(x => x.Name == leagueName);
        double? ex = null, chaos = null;
        if (l is not null)
        {
            ex = await queries.LatestIndexPublicAsync(l.Id, "div_ex", ct);
            chaos = await queries.LatestIndexPublicAsync(l.Id, "chaos_div", ct);
        }
        return (ex ?? fallbackExPerDiv ?? 100, chaos ?? 10);
    }

    /// <summary>A poe.ninja value in the request's unit.</summary>
    private static double ToUnit(double? value, string? ccy, double exPerDiv, double chaosPerDiv) => Unit.PerDiv(new Rates(exPerDiv, chaosPerDiv)) * (value is not { } v ? 0 : ccy switch
    {
        "exalted" => v / exPerDiv,
        "chaos" => v / chaosPerDiv,
        _ => v,
    });

    private static (double? change7d, double[] spark) Spark(string raw)
    {
        var o = JsonNode.Parse(raw)?["sparkLine"];
        var total = (double?)o?["totalChange"];
        var data = (o?["data"] as JsonArray ?? []).Select(n => n is null ? 0 : (double?)n ?? 0).ToArray();
        return (total / 100.0, data);
    }

    private async Task<Dictionary<string, int>> BaseDropLevelsAsync(CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<(string name, int lvl)>(new CommandDefinition("""
            SELECT name, min(drop_level) FROM game_base WHERE item_class NOT IN ('StackableCurrency', 'Omen') GROUP BY name
            """, cancellationToken: ct))).ToDictionary(x => x.name, x => x.lvl);
    }

    /// <summary>Adds the past-league move and, when it is clear, a hint to the note. Supplementary: the verdict stays.</summary>
    private static LootEntryDto WithPast(LootEntryDto e, Dictionary<(string, string), PriorDto> priors)
    {
        if (PastOf(priors, e.Name, e.BaseType) is not { } p) return e;
        var hint = p.N >= Decide.MinLeagues && p.Agree >= Decide.MinAgree && Math.Abs(p.Median) >= 0.25
            ? Loc.T($"; past leagues: usually {p.Median:+0%;-0%} by {p.To}{(p.Median > 0 ? ", selling later may pay" : ", sell early")} (asking prices)",
                $"; прошлые лиги: обычно {p.Median:+0%;-0%} к фазе «{p.To}»{(p.Median > 0 ? ", продать позже может быть выгодно" : ", продавайте рано")} (запрашиваемые цены)")
            : "";
        return e with { Past = p, Note = e.Note + hint };
    }

    private static LootEntryDto ToDto(LootEntry e, string? key) => new(
        e.Item.Kind.ToString().ToLowerInvariant(), e.Item.ItemId, e.Item.Name, e.Item.BaseType, e.Item.Group, e.Item.ValueDiv, e.ValueOther,
        e.Item.Listings, e.Item.DropLevel, e.Item.LevelRequired, e.Item.Change7d,
        e.Verdict switch { LootVerdict.SellToPlayers => "sell", LootVerdict.Keep => "keep", LootVerdict.LowValue => "low", _ => "vendor" },
        e.Suspect, e.Note, e.Item.Icon, key, null, e.Source);

    private sealed record Candidates(Ctx Ctx, string PriceLeague, DateTime? AsOf, Rates Rates,
        List<(LootCandidate c, string? key)> Uniques, List<LootCandidate> Currency, string PriceBasis);

    /// <summary>
    /// All loot candidates with the context to classify them. Live: uniques from poe.ninja, exchange items from CX.
    /// Before the player's league exists or is <see cref="Loot.LiveAfterHours"/> old, the live prices belong to a
    /// different point in a league (the old league's last weeks, Div:Ex several times higher), so past leagues' typical
    /// prices at the same league day stand in.
    /// </summary>
    private async Task<Candidates> CandidatesAsync(int? user, CancellationToken ct) => await CandidatesAsync(await ContextAsync(user, ct), ct);

    private async Task<Candidates> CandidatesAsync(Ctx ctx, CancellationToken ct)
    {
        if (ctx.Dto.Pending || ctx.AgeDays * 24 < Loot.LiveAfterHours)
        {
            var past = await PastCandidatesAsync(ctx, ct);
            if (past is not null) return past;
        }
        var priceLeague = await PriceLeagueAsync(ctx.Dto.Pending ? null : ctx.Dto.LeagueName, ct) ?? ctx.Dto.LeagueName;
        var (exPerDiv, chaosPerDiv) = await RatesForAsync(priceLeague, ctx.Dto.ExPerDiv, ct);
        var (latest, asOf) = await LatestUniquesAsync(priceLeague, ct);
        var baseDrop = await BaseDropLevelsAsync(ct);
        var uniques = latest.Select(u =>
        {
            var (ch7, _) = Spark(u.Raw);
            int? drop = u.BaseType is not null && baseDrop.TryGetValue(u.BaseType, out var d) ? d : null;
            var key = u.Type + ":" + u.ItemKey;
            var corrupted = u.ItemKey.EndsWith("|corrupted", StringComparison.Ordinal);
            return (new LootCandidate(LootKind.Unique, null, u.Name + (corrupted ? " (corrupted)" : ""),
                u.BaseType, u.Category ?? u.Type, ToUnit(u.PrimaryValue, u.PrimaryCcy, exPerDiv, chaosPerDiv), u.ListingCount, drop, u.LevelRequired,
                ch7, null, null, u.Icon, key, corrupted), (string?)key);
        }).ToList();

        var currency = new List<LootCandidate>();
        var priceLeagueDto = (await queries.LeaguesAsync(ct)).FirstOrDefault(l => l.Name == priceLeague) ??
                             (ctx.AdviceLeagueId is { } aid ? await queries.LeagueAsync(aid, ct) : null);
        if (priceLeagueDto is not null)
        {
            var (priors, _, to) = await PriorsAsync(priceLeagueDto.Hardcore, ctx, ct);
            var drop = await DropLevelsAsync(ct);
            var divineId = await YardstickIdAsync(ct);
            foreach (var r in await queries.ItemsAsync(priceLeagueDto.Id, 24 * 7, ct))
            {
                if (r.ItemId == divineId) continue; // the numeraire itself: always keep
                // Only priors with enough agreeing, clean leagues count for "keep" / "sell soon".
                var p = priors.GetValueOrDefault(r.ItemId);
                double? move = p is not null && p.N >= ctx.Rules.MinLeagues && p.Agree >= ctx.Rules.MinAgree ? p.Median : null;
                currency.Add(new LootCandidate(LootKind.Currency, r.ItemId, r.Name, null, r.Category, r.PriceDiv, null,
                    drop.GetValueOrDefault(r.ItemId), null, r.Chg7d, move, ctx.Dto.Horizon ?? to, null));
            }
        }
        var basis = Loc.T($"live {priceLeague} prices", $"текущие цены {priceLeague}")
                    + (asOf is { } a ? Loc.T($" (uniques as of {a:yyyy-MM-dd HH:mm} UTC)", $" (уникальные на {a:yyyy-MM-dd HH:mm} UTC)") : "");
        return new(ctx, priceLeague, asOf, new Rates(exPerDiv, chaosPerDiv), uniques, currency, basis);
    }

    /// <summary>Past leagues need at least this many leagues behind a same-day price.</summary>
    private const int PastMinLeagues = 2;

    /// <summary>Typical prices at the player's league day from past leagues: exchange items from the lifecycle phase
    /// medians, uniques from poe2scout's daily asking prices over the same days. Null when there is no history.</summary>
    private async Task<Candidates?> PastCandidatesAsync(Ctx ctx, CancellationToken ct)
    {
        var phase = ctx.FromPhase;
        var hardcore = ctx.Hardcore;
        int? divineId = await DivineIdAsync(ct), yardId = await YardstickIdAsync(ct);
        var names = await ItemNamesAsync(ct);
        var drop = await DropLevelsAsync(ct);
        await using var c = await db.OpenAsync(ct);
        var agg = (await c.QueryAsync<(int item, double div, double ex, short n, double chaos)>(new CommandDefinition("""
            SELECT item_id, median_div, median_ex, n, median_chaos FROM lifecycle_agg WHERE hardcore = @hardcore AND phase = @phase
            """, new { hardcore, phase = (short)phase.Index }, cancellationToken: ct))).ToList();
        var exPerDiv = agg.FirstOrDefault(a => a.item == divineId).ex;
        if (exPerDiv <= 0) return null;
        var chaosPerDiv = agg.FirstOrDefault(a => a.item == divineId).chaos;
        if (Unit.IsChaos && chaosPerDiv <= 0) return null;
        var rates = new Rates(exPerDiv, chaosPerDiv > 0 ? chaosPerDiv : null);

        var (priors, _, to) = await PriorsAsync(hardcore, ctx, ct);
        var currency = new List<LootCandidate>();
        foreach (var a in agg.Where(a => a.n >= PastMinLeagues && a.item != yardId && a.div > 0 && a.ex > 0 && (!Unit.IsChaos || a.chaos > 0)))
        {
            if (!names.TryGetValue(a.item, out var nm)) continue;
            var p = priors.GetValueOrDefault(a.item);
            double? move = p is not null && p.N >= ctx.Rules.MinLeagues && p.Agree >= ctx.Rules.MinAgree ? p.Median : null;
            currency.Add(new LootCandidate(LootKind.Currency, a.item, nm.Name, null, nm.Category, Unit.IsEx ? a.ex : Unit.IsChaos ? a.chaos : a.div, null,
                drop.GetValueOrDefault(a.item), null, null, move, ctx.Dto.Horizon ?? to, null));
        }

        // Uniques: per league, the median of the daily asking prices inside the phase (enough listings only); then the
        // median over leagues. Corrupted variants are not in poe2scout's history, and they do not drop anyway.
        var rows = (await c.QueryAsync<(string name, string baseType, string category, string? icon, double div, int listings, int leagues)>(new CommandDefinition("""
            WITH per_league AS (
                SELECT d.scout_id, d.league_id,
                       percentile_cont(0.5) WITHIN GROUP (ORDER BY d.avg_div) AS div,
                       percentile_cont(0.5) WITHIN GROUP (ORDER BY d.listings) AS listings
                FROM scout_unique_day d JOIN league l ON l.id = d.league_id
                WHERE l.hardcore = @hardcore AND d.avg_div IS NOT NULL AND d.listings >= @min
                  AND d.day >= (coalesce(l.start_utc, l.first_hour) + make_interval(days => @fromDay))::date
                  AND (@toDay::int IS NULL OR d.day < (coalesce(l.start_utc, l.first_hour) + make_interval(days => @toDay::int))::date)
                GROUP BY d.scout_id, d.league_id)
            SELECT s.name, s.base_type, s.category, s.icon,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY p.div) AS div,
                   percentile_cont(0.5) WITHIN GROUP (ORDER BY p.listings)::int AS listings,
                   count(*)::int AS leagues
            FROM per_league p JOIN scout_unique s ON s.scout_id = p.scout_id
            GROUP BY s.scout_id, s.name, s.base_type, s.category, s.icon
            """, new { hardcore, min = Ledger.Ingest.Scout.ScoutSync.MinListings, fromDay = phase.FromDay, toDay = phase.ToDay },
            cancellationToken: ct))).Where(r => r.leagues >= PastMinLeagues && r.div > 0).ToList();
        // Level requirements come from the newest poe.ninja snapshot (they do not change between leagues).
        var levels = (await c.QueryAsync<(string name, string? baseType, int? level)>(new CommandDefinition("""
            SELECT DISTINCT ON (name, base_type) name, base_type, level_required FROM ninja_item_snapshot
            WHERE ts > now() - interval '7 days' AND level_required IS NOT NULL ORDER BY name, base_type, ts DESC
            """, cancellationToken: ct))).GroupBy(x => (x.name.ToLowerInvariant(), (x.baseType ?? "").ToLowerInvariant()))
            .ToDictionary(g => g.Key, g => g.First().level);
        var baseDrop = await BaseDropLevelsAsync(ct);
        var uniques = rows.Select(r =>
        {
            int? lvl = levels.GetValueOrDefault((r.name.ToLowerInvariant(), r.baseType.ToLowerInvariant()));
            int? bd = baseDrop.TryGetValue(r.baseType, out var d) ? d : null;
            return (new LootCandidate(LootKind.Unique, null, r.name, r.baseType, r.category, Unit.FromDiv(r.div, rates), r.listings, bd, lvl, null, null, null, r.icon), (string?)null);
        }).ToList();

        var basis = Loc.T($"past leagues' typical prices at league {phase.Label} (median of {PastMinLeagues}+ leagues; Div = {exPerDiv:0} Ex then). " +
                    $"Live prices take over once {ctx.Dto.LeagueName} is {Loot.LiveAfterHours:0} hours old.",
            $"типичные цены прошлых лиг в фазе «{phase.Label}» (медиана по {PastMinLeagues}+ лигам; тогда Div = {exPerDiv:0} Ex). " +
                    $"Текущие цены заменят их, когда {ctx.Dto.LeagueName} будет {Loot.LiveAfterHours:0} ч от старта.");
        return new(ctx, Loc.T($"past leagues, {phase.Label}", $"прошлые лиги, {phase.Label}"), null, rates, uniques, currency, basis);
    }

    public async Task<LootDto> LootAsync(int user, int? level, CancellationToken ct)
    {
        var (ctx, priceLeague, asOf, rates, uniques, currency, basis) = await CandidatesAsync(user, ct);
        var exPerDiv = rates.ExPerDiv ?? 0;
        var profile = ctx.Profile with { CharacterLevel = level ?? ctx.Profile.CharacterLevel };
        var priors = await UniquePriorsAsync(ctx, ct);
        var u = Loot.Classify(uniques.Select(x => x.c), profile, rates).Select(e => WithPast(ToDto(e, e.Item.Key), priors)).ToList();
        // With a level set, exchange items are kept only when they can drop for that character; the rest (endgame
        // mechanics, higher tiers) is counted so the page can say what was left out.
        // Each exchange item also carries its Decide verdict (convert now, hold and convert later, sell whenever), the one
        // Find and Decide show for the same span and rules.
        var decide = (await DecideCoreAsync(user, ct)).Dto.Rows.Where(r => r.Kind == "currency" && r.ItemId is not null)
            .GroupBy(r => r.ItemId!.Value).ToDictionary(g => g.Key, g => g.First());
        var cur = Loot.Classify(currency, profile, rates).Select(e => ToDto(e, null))
            .Select(e => e.ItemId is { } id && decide.TryGetValue(id, out var r) ? e with { Decision = r.Decision, SellAt = r.SellAt, Advice = r.Reason } : e)
            .ToList();
        var hidden = currency.Count - cur.Count;
        return new LootDto(ctx.Dto, priceLeague, asOf is null ? null : Unix(asOf.Value), exPerDiv, profile.CharacterLevel, profile.LootMinEx, u, cur,
            await UniqueAccuracyAsync(ctx, ct), basis, hidden);
    }

    public async Task<PriceCheckDto> PriceCheckAsync(int user, string text, CancellationToken ct)
    {
        var item = ItemText.Parse(text) is { } it ? modTiers.WithRolls(it) : null;
        if (item is null)
            return new(false, null, null, null, null, null, false, null, [],
                Loc.T("Could not read that. In game, hover the item and press Ctrl+C, then paste here (the text starts with \"Item Class:\").",
                    "Не удалось прочитать. В игре наведите курсор на предмет, нажмите Ctrl+C и вставьте сюда (текст начинается с «Item Class:»)."));
        var (ctx, priceLeague, _, rates, uniques, currency, _) = await CandidatesAsync(user, ct);
        var profile = ctx.Profile with { CharacterLevel = null };
        var name = item.Name.Trim();
        if (item.Rarity.Equals("Unique", StringComparison.OrdinalIgnoreCase))
        {
            var hits = uniques.Where(x => x.c.Name.StartsWith(name, StringComparison.OrdinalIgnoreCase)
                                          && (item.BaseType is null || x.c.BaseType is null || x.c.BaseType == item.BaseType)).ToList();
            // Unidentified: the text names only the base. List every unique on that base (Exiled Exchange 2's resolver).
            if (hits.Count == 0 && (item.Unidentified || item.BaseType is null))
            {
                var onBase = uniques.Where(x => string.Equals(x.c.BaseType, name, StringComparison.OrdinalIgnoreCase)
                                                && !x.c.Name.EndsWith("(corrupted)", StringComparison.Ordinal)).ToList();
                if (onBase.Count > 0)
                {
                    var cands = Loot.Classify(onBase.Select(x => x.c), profile, rates).Select(e => ToDto(e, e.Item.Key))
                        .OrderByDescending(e => e.ValueDiv).ToList();
                    var list = string.Join(", ", cands.Take(8).Select(e => $"{e.Name} ≈ {Loot.Price(e.ValueDiv, rates)}"));
                    return new(true, item.ItemClass, item.Rarity, item.Name, item.BaseType, item.StackSize, true, cands[0], cands.Skip(1).ToList(),
                        Loc.T($"Unidentified {name}: it is one of {cands.Count} unique{(cands.Count == 1 ? "" : "s")} on this base — {list}. Identify it (Scroll of Wisdom) and paste it again for its own price.",
                            $"Неопознанный {name}: это один из уникальных предметов на этой базе ({cands.Count}) — {list}. Опознайте его (Scroll of Wisdom) и вставьте снова, чтобы узнать его цену."));
                }
            }
            var wanted = hits.Where(x => x.c.Name.EndsWith("(corrupted)", StringComparison.Ordinal) == item.Corrupted).ToList();
            if (wanted.Count == 0) wanted = hits;
            var entries = Loot.Classify(wanted.Select(x => x.c), profile, rates)
                .Select(e => ToDto(e, e.Item.Key)).OrderByDescending(e => e.Listings ?? 0).ToList();
            if (entries.Count == 0)
                return new(true, item.ItemClass, item.Rarity, item.Name, item.BaseType, item.StackSize, false, null, [],
                    Loc.T($"No price for {name} in {priceLeague}. It is probably rare enough that nobody lists it, or cheap enough that nobody bothers: check the trade site by hand if you are unsure.",
                        $"Нет цены на {name} в {priceLeague}. Вероятно, он настолько редкий, что его никто не выставляет, или настолько дешёвый, что никто не утруждается: если сомневаетесь, проверьте сайт торговли вручную."));
            var best = entries[0];
            return new(true, item.ItemClass, item.Rarity, item.Name, item.BaseType, item.StackSize, true, best, entries.Skip(1).ToList(),
                $"{name}: {best.Note}" + (entries.Count > 1 ? Loc.T(" (several variants: price depends on rolls/corruption)", " (несколько вариантов: цена зависит от роллов/осквернения)") : ""));
        }
        if (item.Rarity is "Rare" or "Magic" or "Normal")
        {
            // No price feed for bases or rares: the hand-kept reference of bases crafters want (Decide page) answers.
            // No price feed for bases or rares: the item's own modifiers (DropCheck) and the hand-kept base reference answer.
            var read = DropCheck.Read(item);
            var (verdict, why) = (read.Decision, read.Reason);
            if (read.Signals.Count == 0 && !read.Use && NonUnique.Match(item.BaseType ?? item.Name, item.ItemLevel) is { } hit && verdict is Decision.Sell or Decision.Check)
                why = await BaseTimingAsync(ctx, hit, verdict, why, ct);
            why = $"{Decide.Label(verdict)}: {why}";
            if (read.Tiers.Count > 0)
                why += Loc.T($" Good modifier tiers (T1 = best): {string.Join("; ", read.Tiers)}.", $" Хорошие тиры свойств (T1 — лучший): {string.Join("; ", read.Tiers)}.");
            return new(true, item.ItemClass, item.Rarity, item.Name, item.BaseType, item.StackSize, false, null, [], why);
        }
        if (string.Equals(name, Unit.Orb, StringComparison.OrdinalIgnoreCase))
            return new(true, item.ItemClass, item.Rarity, item.Name, item.BaseType, item.StackSize, true, null, [],
                !Unit.IsDiv ? Loc.T($"{Unit.Orb}: the currency you count in. Spend it on your character or turn the spare ones into something that holds value.",
                    $"{Unit.Orb}: валюта, в которой вы считаете. Тратьте на персонажа или меняйте лишние на то, что сохраняет стоимость.") :
                Loc.T("Divine Orb: the main currency. Keep it; everything here is priced in Divines.", "Divine Orb: основная валюта. Оставьте её; всё здесь оценено в Divine."));
        var priced = currency.Where(c => c.ItemId is not null).Select(c => (c.ItemId!.Value, c.Name)).ToList();
        // Uncut gems: the level line picks the exchange item, never the most traded level.
        var match = item.GemLevel is not null && item.LookupName != item.Name
            ? priced.Where(c => c.Name.Equals(item.LookupName, StringComparison.OrdinalIgnoreCase)).Select(c => ((int Id, string Name)?)c).FirstOrDefault()
            : HoldingsParser.Match(name, priced);
        if (match is null)
            return new(true, item.ItemClass, item.Rarity, item.Name, item.BaseType, item.StackSize, false, null, [],
                Loc.T($"No exchange price for {name} in {priceLeague}.", $"Нет цены биржи на {name} в {priceLeague}."));
        var cand = currency.First(c => c.ItemId == match.Value.Id);
        var entry = ToDto(Loot.Classify([cand], profile, rates)[0], null);
        var stack = (item.StackSize is { } st && st > 1
            ? Loc.T($" · your stack of {st:0} ≈ {Loot.Price(cand.ValueDiv * st, rates)}", $" · ваша стопка из {st:0} ≈ {Loot.Price(cand.ValueDiv * st, rates)}")
            : "") + FullStack(item, cand.ValueDiv, rates);
        return new(true, item.ItemClass, item.Rarity, item.Name, item.BaseType, item.StackSize, true, entry, [], $"{cand.Name}: {entry.Note}{stack}");
    }

    // ---- Loot filter ----

    /// <summary>A custom base filter (Ledger:BaseFilterPath, or filters/base.filter) wins over the downloaded NeverSink one.</summary>
    public string? CustomBaseFilterPath => config["Ledger:BaseFilterPath"] is { Length: > 0 } p ? p
        : Ledger.Ingest.GameData.FilterBaseSync.Dir(config) is { } d && File.Exists(Path.Combine(d, "base.filter")) ? Path.Combine(d, "base.filter") : null;

    public string? FilterOutputPath => config["Ledger:FilterOutputPath"] is { Length: > 0 } p ? p : null;

    public async Task<(string Text, string League)> LootFilterAsync(int user, double? minEx, CancellationToken ct, int? strictness = null,
        double? t1 = null, double? t2 = null, double? t3 = null)
    {
        var (ctx, priceLeague, _, rates, uniques, currency, basis) = await CandidatesAsync(user, ct);
        var exPerDiv = rates.ExPerDiv ?? 0;
        // The filter highlights everything valuable whatever the level: a valuable drop is never a nuisance.
        var profile = ctx.Profile with { CharacterLevel = null, LootMinEx = minEx ?? ctx.Profile.LootMinEx };
        var entries = Loot.Classify(uniques.Select(u => u.c).Concat(currency), profile, rates);
        var level = strictness ?? LootFilter.AutoStrictness(ctx.Profile.CharacterLevel);
        var bp = CustomBaseFilterPath is { } custom && File.Exists(custom) ? custom : Ledger.Ingest.GameData.FilterBaseSync.BasePath(config, level);
        var baseText = bp is not null ? await File.ReadAllTextAsync(bp, ct) : null;
        return (LootFilter.Generate(entries, profile, ctx.Dto.LeagueName, time.GetUtcNow().UtcDateTime, baseText, basis, ctx.Profile.CharacterLevel, (t1, t2, t3), Unit.PerDiv(rates)), priceLeague);
    }

    /// <summary>What each highlight tier would hold with these bounds: Scalpel's economy audit, before writing the filter.</summary>
    public async Task<LootFilterPreviewDto> LootFilterPreviewAsync(int user, double? minEx, double? t1, double? t2, double? t3, CancellationToken ct)
    {
        var (ctx, priceLeague, _, rates, uniques, currency, basis) = await CandidatesAsync(user, ct);
        var exPerDiv = rates.ExPerDiv ?? 0;
        var profile = ctx.Profile with { CharacterLevel = null, LootMinEx = minEx ?? ctx.Profile.LootMinEx };
        var entries = Loot.Classify(uniques.Select(u => u.c).Concat(currency), profile, rates);
        var tiers = LootFilter.TiersFor(ctx.Profile.CharacterLevel, (t1, t2, t3), Unit.PerDiv(rates));
        var d = LootFilter.DefaultBounds(ctx.Profile.CharacterLevel, Unit.PerDiv(rates));
        var rows = LootFilter.Preview(entries, tiers)
            .Select(x => new LootFilterTierDto(x.Tier.Name, x.Tier.MinDiv, x.Tier.Sound is not null, x.Count, x.Top)).ToList();
        return new(priceLeague, basis, exPerDiv, profile.LootMinEx, ctx.Profile.CharacterLevel, [d.T1, d.T2, d.T3], rows);
    }

    public async Task<LootFilterInfoDto> LootFilterInfoAsync(int user, CancellationToken ct)
    {
        var profile = (await player.ProfileAsync(user, ct)).Profile ?? DefaultProfile;
        var custom = CustomBaseFilterPath is { } c && File.Exists(c) ? c : null;
        var levels = Ledger.Ingest.GameData.FilterBaseSync.Strictness
            .Select((name, i) => new FilterLevelDto(i, name, Ledger.Ingest.GameData.FilterBaseSync.BasePath(config, i) is not null)).ToList();
        return new(custom is not null, custom is null ? null : Path.GetFileName(custom),
            Ledger.Ingest.GameData.FilterBaseSync.Version(config), LootFilter.AutoStrictness(profile.CharacterLevel), profile.CharacterLevel, levels);
    }

    // ---- Advice log (for measuring the hit rate later) ----

    /// <summary>Records the current picks of the player's league (or the default league) once per derived hour.</summary>
    public async Task<int> RecordAdviceAsync(CancellationToken ct)
    {
        // The log keeps horizon and factor texts in English, whatever language the caller runs in.
        using var english = Loc.Use(Loc.En);
        using var divines = Unit.Use(Unit.Div);
        // Measured on the default profile in the live default league: the log is about the advice, not about one user.
        // Before a planned league starts, the current league's advice is still logged, so hit rates build up meanwhile.
        var ctx = await ContextForAsync(DefaultProfile with { League = null, PlannedLeagueName = null, PlannedStartUtc = null }, null, ct);
        if (ctx.Launch || ctx.AdviceLeagueId is not { } leagueId || ctx.Dto.AsOf is not { } asOf) return 0;
        var advice = await queries.AdviceCoreAsync(leagueId, "now", 10, 25, ctx.Profile, ct);
        if (advice is null) return 0;
        var (dto, buy, sell, currency, live) = advice.Value;
        var hour = DateTimeOffset.FromUnixTimeSeconds(asOf).UtcDateTime;
        var rows = buy.Select(p => (p, side: "buy")).Concat(sell.Select(p => (p, side: "sell")))
            .Concat(currency.Select(p => (p, side: p.Side == AdviceSide.Buy ? "currency_buy" : "currency_sell")))
            .Select(x => new
            {
                hour, leagueId, item = x.p.ItemId, x.side, score = x.p.Score, expected = x.p.ExpectedMedian, horizon = x.p.Horizon,
                age = dto.AgeDays, price = live.TryGetValue(x.p.ItemId, out var r) ? r.PriceDiv : (double?)null,
                factors = System.Text.Json.JsonSerializer.Serialize(x.p.Factors),
            }).ToList();
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteAsync("""
            INSERT INTO advice_log (hour, league_id, item_id, side, score, expected, horizon, age_days, price_div, factors)
            VALUES (@hour, @leagueId, @item, @side, @score, @expected, @horizon, @age, @price, @factors::jsonb)
            ON CONFLICT DO NOTHING
            """, rows);
    }

    // ---- Unique economy ----

    /// <summary>Past-league moves of uniques (poe2scout asking prices) from now to the horizon, by (name, base type).
    /// When the horizon falls inside the current phase, to the next phase.</summary>
    private static (Phase From, Phase To)? UniqueSpan(Ctx ctx) =>
        ctx.ToOrNext == ctx.From ? null : (ctx.FromPhase, Lifecycle.Phases[ctx.ToOrNext]);

    private async Task<AccuracyDto?> UniqueAccuracyAsync(Ctx ctx, CancellationToken ct) =>
        UniqueSpan(ctx) is var (f, t) ? await queries.AccuracyAsync("unique", f.Index, t.Index, ct) : null;

    private async Task<Dictionary<(string, string), PriorDto>> UniquePriorsAsync(Ctx ctx, CancellationToken ct)
    {
        if (UniqueSpan(ctx) is not var (from, to)) return [];
        await using var c = await db.OpenAsync(ct);
        var rows = await c.QueryAsync<(string name, string baseType, double md, double lo, double hi, short n, float agree, short excluded)>(new CommandDefinition($"""
            SELECT s.name, s.base_type, {MoveCols("m.")}, m.excluded
            FROM unique_lifecycle_move m JOIN scout_unique s ON s.scout_id = m.scout_id
            WHERE m.hardcore = @hc AND m.from_phase = @f AND m.to_phase = @t
            """, new { hc = ctx.Dto.League?.Hardcore ?? false, f = (short)from.Index, t = (short)to.Index }, cancellationToken: ct));
        var result = new Dictionary<(string, string), PriorDto>();
        foreach (var r in rows)
            result[(r.name.ToLowerInvariant(), r.baseType.ToLowerInvariant())] = PriorDto.Of(r.md, r.lo, r.hi, r.n, r.agree, r.excluded, from.Label, to.Label);
        return result;
    }

    private static PriorDto? PastOf(Dictionary<(string, string), PriorDto> priors, string name, string? baseType) =>
        priors.GetValueOrDefault((name.ToLowerInvariant(), (baseType ?? "").ToLowerInvariant()));

    public async Task<UniquesDto> UniquesAsync(int? user, CancellationToken ct)
    {
        var ctx = await ContextAsync(user, ct);
        var priors = await UniquePriorsAsync(ctx, ct);
        var priceLeague = await PriceLeagueAsync(ctx.Dto.Pending ? null : ctx.Dto.LeagueName, ct) ?? ctx.Dto.LeagueName;
        var (exPerDiv, chaosPerDiv) = await RatesForAsync(priceLeague, ctx.Dto.ExPerDiv, ct);
        var rates = new Rates(exPerDiv, chaosPerDiv);
        var (latest, asOf) = await LatestUniquesAsync(priceLeague, ct);
        var baseDrop = await BaseDropLevelsAsync(ct);
        await using var c = await db.OpenAsync(ct);
        // Our own history: value about 24 h ago per item (poe.ninja's sparkline gives the 7-day change).
        var dayAgo = (await c.QueryAsync<(string type, string key, double? pv, string? ccy)>(new CommandDefinition("""
            SELECT DISTINCT ON (type, item_key) type, item_key, primary_value, primary_ccy FROM ninja_item_snapshot
            WHERE league = @priceLeague AND ts <= now() - interval '23 hours' AND ts > now() - interval '30 hours'
            ORDER BY type, item_key, ts DESC
            """, new { priceLeague }, cancellationToken: ct))).ToDictionary(x => (x.type, x.key), x => ToUnit(x.pv, x.ccy, exPerDiv, chaosPerDiv));
        var rows = latest.Select(u =>
        {
            var v = ToUnit(u.PrimaryValue, u.PrimaryCcy, exPerDiv, chaosPerDiv);
            var (ch7, spark) = Spark(u.Raw);
            double? ch24 = dayAgo.TryGetValue((u.Type, u.ItemKey), out var old) && old > 0 ? v / old - 1 : null;
            var suspect = Loot.UniqueSuspect(u.ListingCount, v, Unit.PerDiv(rates));
            int? drop = u.BaseType is not null && baseDrop.TryGetValue(u.BaseType, out var d) ? d : null;
            return new UniqueRowDto(u.Type + ":" + u.ItemKey, u.Name + (u.ItemKey.EndsWith("|corrupted", StringComparison.Ordinal) ? " (corrupted)" : ""),
                u.BaseType, u.Category, u.Type, v, Unit.Other(v, rates), u.ListingCount, u.LevelRequired, drop, ch24, ch7, suspect, u.Icon, spark,
                PastOf(priors, u.Name, u.BaseType));
        }).OrderByDescending(r => r.ValueDiv).ToList();
        return new UniquesDto(priceLeague, asOf is null ? null : Unix(asOf.Value), exPerDiv, rows, await UniqueAccuracyAsync(ctx, ct));
    }

    public async Task<UniqueHistoryDto?> UniqueHistoryAsync(string key, CancellationToken ct)
    {
        var ctx = await ContextAsync(null, ct);
        var priceLeague = await PriceLeagueAsync(ctx.Dto.Pending ? null : ctx.Dto.LeagueName, ct) ?? ctx.Dto.LeagueName;
        var colon = key.IndexOf(':');
        if (colon <= 0) return null;
        var (type, itemKey) = (key[..colon], key[(colon + 1)..]);
        var (exPerDiv, chaosPerDiv) = await RatesForAsync(priceLeague, ctx.Dto.ExPerDiv, ct);
        await using var c = await db.OpenAsync(ct);
        var rows = (await c.QueryAsync<(DateTime ts, string name, string? baseType, double? pv, string? ccy, int? listings)>(new CommandDefinition("""
            SELECT ts, name, base_type, primary_value, primary_ccy, listing_count FROM ninja_item_snapshot
            WHERE league = @priceLeague AND type = @type AND item_key = @itemKey ORDER BY ts
            """, new { priceLeague, type, itemKey }, cancellationToken: ct))).ToList();
        if (rows.Count == 0) return null;
        var name = rows[^1].name;
        var baseType = rows[^1].baseType ?? "";
        var past = (await c.QueryAsync<(string league, DateTime start, DateTime day, double div, double ex, int listings, double? chaos)>(new CommandDefinition("""
            SELECT l.name, coalesce(l.start_utc, l.first_hour), d.day, d.avg_div, d.avg_ex, d.listings, d.avg_chaos
            FROM scout_unique_day d JOIN scout_unique s ON s.scout_id = d.scout_id JOIN league l ON l.id = d.league_id
            WHERE lower(s.name) = lower(@name) AND lower(s.base_type) = lower(@baseType) AND d.avg_div IS NOT NULL AND d.listings >= @min
              AND (@chaosView = false OR d.avg_chaos IS NOT NULL)
            ORDER BY l.first_hour, d.day
            """, new { name, baseType, min = Ledger.Ingest.Scout.ScoutSync.MinListings, chaosView = Unit.IsChaos }, cancellationToken: ct)))
            .GroupBy(r => r.league)
            .Select(g => new PastLeagueCurveDto(g.Key, g.Select(r => new PastPointDto(Math.Round((r.day - r.start).TotalDays + 0.5, 1), Unit.Rotate(r.div, r.ex, r.chaos ?? 0).Yard, Unit.Rotate(r.div, r.ex, r.chaos ?? 0).Other, r.listings)).ToList()))
            .ToList();
        var current = past.FirstOrDefault(l => l.League == priceLeague);
        return new UniqueHistoryDto(key, name, rows[^1].baseType, priceLeague,
            rows.Select(r => new UniquePointDto(Unix(r.ts), ToUnit(r.pv, r.ccy, exPerDiv, chaosPerDiv), r.listings)).ToList(),
            past.Where(l => l.League != priceLeague).ToList(), current);
    }
}
