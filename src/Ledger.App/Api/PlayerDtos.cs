using Ledger.Core;
using Ledger.Core.Analytics;

namespace Ledger.App.Api;

// ---- Player context: which league, which day, which horizon ----

public sealed record MilestoneDto(string Label, int Day);

/// <param name="Rules">The shared verdict thresholds (the sell bar is <paramref name="LootMinEx"/>); null = defaults.</param>
public sealed record ProfileDto(
    string? League, string? PlannedLeagueName, long? PlannedStart, IReadOnlyList<MilestoneDto> Milestones, int? StopDay,
    string Objective, int? CharacterLevel, int ActionsPerSession, double ExReserve, double LootMinEx, long? UpdatedAt,
    RulesDto? Rules = null);

/// <summary>The shared verdict thresholds: past leagues needed, agreement share, the rise and fall (fractions) that count,
/// and the daily volume (Div) an exchange item needs to count as liquid.</summary>
public sealed record RulesDto(int MinLeagues, double MinAgree, double HoldMove, double FallMove, double MinVolDiv);

/// <param name="Pending">True while the planned league has not started (or is not in the data yet): advice uses the
/// launch view (day 0 from past leagues) and prices from the current league.</param>
/// <param name="AgeDays">League day now; negative before the planned start.</param>
/// <param name="DataLeagueId">The league whose market data the pages show: the advised league, or before the planned
/// league exists the current default league.</param>
/// <param name="FromPhase">Start of the span every number is measured over (lifecycle phase index).</param>
/// <param name="ToPhase">End of the span; null when the horizon is inside the current phase.</param>
/// <param name="CustomSpan">The context bar picked the span (not now → your horizon).</param>
/// <param name="Thresholds">The rules in force on every page (profile plus the context bar's overrides).</param>
/// <param name="Defaults">The built-in rules (and the profile's sell bar), for "reset".</param>
/// <param name="Unit">What every page counts and judges in: "div" or "ex" (<see cref="Ledger.Core.Unit"/>). DTO fields named "…Div" are in
/// it, their "…Ex" partners in the other one; <paramref name="ExPerDiv"/> is always the real rate.</param>
/// <param name="UnitPerDiv">Units per Divine (1, or the Exalted rate): turns the Div-based liquidity rule into the unit.</param>
/// <param name="LeaguePicked">The context bar picked the league (not the profile's).</param>
public sealed record ContextDto(
    ProfileDto Profile, LeagueDto? League, string LeagueName, bool Pending, long? Start, double AgeDays, string PhaseLabel,
    string? Horizon, double? HorizonDay, double? ExPerDiv, long? AsOf, long ServerTime,
    int? DataLeagueId, int FromPhase, int? ToPhase, string SpanLabel, bool CustomSpan,
    DecideThresholdsDto Thresholds, DecideThresholdsDto Defaults, IReadOnlyList<PhaseDto> Phases, bool LeaguePicked,
    string Unit, double UnitPerDiv, double? ChaosPerDiv = null);

public static class ContextDtoExtensions
{
    /// <summary>The live anchor rates of the context's league.</summary>
    public static Core.Rates Rates(this ContextDto d) => new(d.ExPerDiv, d.ChaosPerDiv);
}

// ---- Holdings ----

public sealed record HoldingDto(int ItemId, string Name, string Category, double Qty, double? PriceDiv, double? ValueDiv, long UpdatedAt);

public sealed record HoldingsDto(IReadOnlyList<HoldingDto> Items, double WealthDiv, double? WealthEx, long? OldestUpdate);

public sealed record HoldingInputDto(int ItemId, double Qty);

public sealed record SaveHoldingsDto(IReadOnlyList<HoldingInputDto> Items, bool Replace);

public sealed record ParseTextDto(string Text);

public sealed record ParsedHoldingDto(int ItemId, string Name, double Qty, string Source);

public sealed record ParseResultDto(IReadOnlyList<ParsedHoldingDto> Items, IReadOnlyList<string> Unknown);

public sealed record ItemNameDto(int ItemId, string Name, string Category);

// ---- Today ----

public sealed record TodayActionDto(
    string Kind, int ItemId, string Name, string Category, double Qty, double PriceDiv, double ValueDiv, double ExpectedGainDiv,
    double ExpectedMove, string Horizon, string Instruction, string SkipIf, string Why, IReadOnlyList<AdviceFactorDto> Factors);

public sealed record WatchDto(int ItemId, string Name, string Category, string Side, double ExpectedMove, string Horizon, string Why);

public sealed record TodayDto(
    ContextDto Context, string Basis, IReadOnlyList<string> BasisLeagues, double WealthDiv, double? WealthEx, int HoldingsCount,
    long? HoldingsUpdated, IReadOnlyList<AdvicePickDto> Currency, IReadOnlyList<TodayActionDto> Actions, IReadOnlyList<WatchDto> Watch,
    IReadOnlyList<string> Notes, AccuracyDto? Accuracy = null, string? HoldVerdict = null);

// ---- Loot ----

/// <param name="Decision">For exchange items: the Decide verdict (SellNow, SellLater, Buy, Sell, Store, Check, Vendor) over the
/// context bar's span, so the Loot page says the same as Find and Decide; null when Decide has no row for it.</param>
/// <param name="SellAt">For holds: the phase to sell or convert in.</param>
/// <param name="Advice">The Decide reason (what to do, why, from how many leagues).</param>
public sealed record LootEntryDto(
    string Kind, int? ItemId, string Name, string? BaseType, string Group, double ValueDiv, double ValueEx, int? Listings,
    int? DropLevel, int? LevelRequired, double? Change7d, string Verdict, string? Suspect, string Note, string? Icon, string? Key,
    PriorDto? Past = null, string? Source = null, string? Decision = null, string? SellAt = null, string? Advice = null);

/// <param name="PriceBasis">Where the prices come from: the live league, or past leagues at the same league day.</param>
/// <param name="CurrencyHidden">Exchange items left out because they cannot drop at the character's level.</param>
public sealed record LootDto(
    ContextDto Context, string PriceLeague, long? UniquesAsOf, double ExPerDiv, int? CharacterLevel, double LootMinEx,
    IReadOnlyList<LootEntryDto> Uniques, IReadOnlyList<LootEntryDto> Currency, AccuracyDto? Accuracy = null,
    string PriceBasis = "", int CurrencyHidden = 0);

public sealed record PriceCheckDto(
    bool Parsed, string? ItemClass, string? Rarity, string? Name, string? BaseType, double? StackSize,
    bool Found, LootEntryDto? Entry, IReadOnlyList<LootEntryDto> Alternatives, string Message);

// ---- Unique-item economy ----

public sealed record UniqueRowDto(
    string Key, string Name, string? BaseType, string? Category, string Type, double ValueDiv, double ValueEx, int? Listings,
    int? LevelRequired, int? DropLevel, double? Change24h, double? Change7d, string? Suspect, string? Icon, double[] Spark,
    PriorDto? Past = null);

public sealed record UniquesDto(string PriceLeague, long? AsOf, double ExPerDiv, IReadOnlyList<UniqueRowDto> Items, AccuracyDto? Accuracy = null);

public sealed record UniquePointDto(long T, double ValueDiv, int? Listings);

/// <param name="Points">Our hourly poe.ninja snapshots (poe.ninja recomputes about daily, so mostly repeats).</param>
/// <param name="Past">The same unique in past leagues (poe2scout daily asking prices, supplementary), by league day.</param>
/// <param name="Current">The price league itself, day by day (poe2scout daily asking prices); null when poe2scout has none.</param>
public sealed record UniqueHistoryDto(string Key, string Name, string? BaseType, string PriceLeague, IReadOnlyList<UniquePointDto> Points,
    IReadOnlyList<PastLeagueCurveDto>? Past = null, PastLeagueCurveDto? Current = null);

/// <param name="Points">Daily median asking price (Div) by league day; days with fewer than 3 listings are left out.</param>
public sealed record PastLeagueCurveDto(string League, IReadOnlyList<PastPointDto> Points);

public sealed record PastPointDto(double Day, double ValueDiv, double ValueEx, int Listings);

// ---- Screener extras: prior to the player's horizon per item ----

/// <summary>What the item did in past leagues over a span (median change in Divines, min..max, leagues, share agreeing).
/// For uniques it comes from poe2scout's asking prices: supplementary, it never decides a verdict.</summary>
/// <summary>A past-league move over the span, with the shared yardstick: <paramref name="Expected"/> is the headline every
/// page shows (median shrunk for few or disagreeing leagues, after the round trip); <paramref name="Net"/> and
/// <paramref name="WorstNet"/> are the median and the worst league after the round trip.</summary>
public sealed record PriorDto(double Median, double Lo, double Hi, int N, double Agree, int Excluded, string From, string To,
    double Expected, double Net, double WorstNet, string Confidence)
{
    /// <param name="divine">The Divine itself: the yardstick, Expected 0.</param>
    public static PriorDto Of(double median, double lo, double hi, int n, double agree, int excluded, string from, string to, bool divine = false)
    {
        var o = divine ? Outlook.Divine(n) : Outlook.From(median, lo, hi, n, agree);
        return new(median, lo, hi, n, agree, excluded, from, to, o.Expected, o.Net, o.WorstNet, o.Confidence);
    }
}

public sealed record ScreenerRowDto(ItemRowDto Row, int? DropLevel, PriorDto? Prior);

public sealed record ScreenerDto(string? Horizon, string Basis, IReadOnlyList<ScreenerRowDto> Rows);

/// <param name="Custom">True when a custom base filter is used instead of NeverSink's.</param>
/// <param name="AutoStrictness">Strictness picked from the character level when none is asked for.</param>
public sealed record LootFilterInfoDto(bool Custom, string? CustomName, string? Version, int AutoStrictness, int? CharacterLevel, IReadOnlyList<FilterLevelDto> Levels);

public sealed record FilterLevelDto(int Level, string Name, bool Available);

/// <summary>The filter's highlight tiers with the bounds asked for: what each holds (count and the most valuable names).
/// <paramref name="Defaults"/>: the character level's bounds for T1, T2, T3 in Div.</summary>
public sealed record LootFilterPreviewDto(string League, string? PriceBasis, double ExPerDiv, double MinEx, int? CharacterLevel, IReadOnlyList<double> Defaults,
    IReadOnlyList<LootFilterTierDto> Tiers);

/// <summary>One highlight tier: its lower bound (0 = the sell threshold), whether it beams and sounds, and what lands in it.</summary>
public sealed record LootFilterTierDto(string Name, double MinDiv, bool Loud, int Count, IReadOnlyList<string> Top);

// ---- Where to keep wealth ----

/// <summary>One place to keep wealth over the span, measured four ways (fractions; null when not measurable).</summary>
/// <param name="Anchor">Divine, Exalted or Chaos: always listed.</param>
/// <param name="VsDiv">Median change in Divines over the span across past leagues (0 for the Divine).</param>
/// <param name="VsBasket">Median change in purchasing power (against a volume-weighted basket of everything else).</param>
/// <param name="NetVsDiv">VsDiv after the cost of switching out of Divines and back.</param>
/// <param name="Agree">Share of leagues that beat holding Divines (for the Divine: that lost purchasing power).</param>
/// <param name="Liquid">Enough daily volume now to move wealth in and out.</param>
/// <param name="Best">The recommended place to keep wealth over this span.</param>
public sealed record StoreRowDto(
    int ItemId, string Name, string Category, bool Anchor, double? VsDiv, double? VsEx, double? VsChaos, double? VsBasket,
    double? LoVsDiv, double? HiVsDiv, double? NetVsDiv, int N, double Agree, double? Vol24hDiv, bool Liquid, bool Best,
    string? Caveat, double? MovedSoFar, double? Expected, double? WorstNet, string Confidence);

/// <param name="SwitchCost">Round-trip cost of moving wealth out of Divines and back (fraction).</param>
public sealed record StoreDto(
    ContextDto Context, string From, string To, double SwitchCost, int BasketLeagues, int BasketItems, StoreRowDto? Best,
    string Verdict, IReadOnlyList<StoreRowDto> Rows, AccuracyDto? Accuracy = null);

/// <summary>A patch-note caveat (entered by hand from patch notes).</summary>
public sealed record CaveatDto(int Id, int? ItemId, string? ItemName, string? UniqueName, string Effect, string Note, string? Source, string? Url, string? Patch, bool HistoryApplies);

// ---- Sign-in, sessions, Telegram link, push ----

/// <param name="GoogleClientId">Google OAuth client id for the sign-in button; null when sign-in is not configured.</param>
/// <param name="AuthDisabled">True on a local development host where every visitor is the local user.</param>
public sealed record AuthConfigDto(string? GoogleClientId, bool AuthDisabled);
public sealed record GoogleSignInDto(string Credential, string? Label);
/// <param name="Lang">The account's stored language ("en" or "ru"); null when nobody is signed in.</param>
/// <param name="Unit">The currency the account counts in ("div" or "ex"); null when nobody is signed in.</param>
public sealed record MeDto(bool SignedIn, string? Name, bool AuthDisabled, string? Lang, string? Unit);

/// <summary>The account's language for Telegram and push messages: "en" or "ru".</summary>
public sealed record LangDto(string Lang);
/// <summary>The currency the account's Telegram and push messages count in: "div" or "ex".</summary>
public sealed record UnitDto(string Unit);
public sealed record SessionDto(int Id, string Label, long CreatedAt, long LastSeenAt, bool Current);
/// <param name="Available">False when the server runs no bot.</param>
public sealed record TelegramStatusDto(bool Available, string? BotUsername, bool Linked);
public sealed record TelegramLinkDto(string Code, string? BotUsername, int ExpiresInSeconds);
public sealed record PushKeyDto(string PublicKey);
public sealed record PushSubscriptionDto(string Endpoint, string P256dh, string Auth);
public sealed record PushTestDto(int Delivered);

public static class ProfileMapping
{
    private static long? Unix(DateTime? d) => d is null ? null : new DateTimeOffset(DateTime.SpecifyKind(d.Value, DateTimeKind.Utc)).ToUnixTimeSeconds();

    public static ProfileDto ToDto(PlayerProfile p, DateTime? updated) => new(
        p.League, p.PlannedLeagueName, Unix(p.PlannedStartUtc), p.Milestones.Select(m => new MilestoneDto(Milestone.Display(m.Label), m.Day)).ToList(),
        p.StopDay, p.Objective.ToString().ToLowerInvariant(), p.CharacterLevel, p.ActionsPerSession, p.ExReserve, p.LootMinEx, Unix(updated),
        p.EffectiveRules is var r ? new RulesDto(r.MinLeagues, r.MinAgree, r.HoldMove, r.FallMove, r.MinVolDiv) : null);

    /// <returns>The profile, or an error message.</returns>
    public static (PlayerProfile? Profile, string? Error) FromDto(ProfileDto d)
    {
        if (!Enum.TryParse<Objective>(d.Objective, ignoreCase: true, out var objective))
            return (null, Loc.T("objective must be accumulate, preserve or burn", "цель должна быть accumulate, preserve или burn (накопление, сохранение или трата)"));
        if (d.ActionsPerSession is < 1 or > 10) return (null, Loc.T("actionsPerSession must be 1–10", "действий за сессию должно быть 1–10"));
        if (d.CharacterLevel is < 1 or > 100) return (null, Loc.T("characterLevel must be 1–100", "уровень персонажа должен быть 1–100"));
        if (d.StopDay is < 1 or > 1000) return (null, Loc.T("stopDay must be 1–1000", "день остановки должен быть 1–1000"));
        if (d.Milestones.Any(m => m.Day is < 0 or > 1000 || string.IsNullOrWhiteSpace(m.Label)))
            return (null, Loc.T("milestones need a label and a day 0–1000", "у этапа должны быть название и день 0–1000"));
        if (d.ExReserve < 0 || d.LootMinEx < 0) return (null, Loc.T("exReserve and lootMinEx must be ≥ 0", "запас Exalted и порог добычи должны быть ≥ 0"));
        return (new PlayerProfile(
            string.IsNullOrWhiteSpace(d.League) ? null : d.League.Trim(),
            string.IsNullOrWhiteSpace(d.PlannedLeagueName) ? null : d.PlannedLeagueName.Trim(),
            d.PlannedStart is { } s ? DateTimeOffset.FromUnixTimeSeconds(s).UtcDateTime : null,
            d.Milestones.OrderBy(m => m.Day).Select(m => new Milestone(Milestone.Stored(m.Label.Trim()), m.Day)).ToList(),
            d.StopDay, objective, d.CharacterLevel, d.ActionsPerSession, d.ExReserve, d.LootMinEx,
            d.Rules is { } r ? new DecideRules(r.MinLeagues, r.MinAgree, r.HoldMove, r.FallMove, r.MinVolDiv).Clamp() : null), null);
    }
}

// ---- Decide: every asset, one verdict, one yardstick ----

/// <param name="Kind">currency · unique · base.</param>
/// <param name="Decision">Buy · SellNow · SellLater · Store · Sell · Check · Vendor.</param>
/// <param name="MoveDiv">Past leagues' median move in Divines to the target phase (Lo/Hi: worst and best league).</param>
/// <param name="VsBasket">Expected change in purchasing power to the target phase (the Divine's own included): comparable across rows.</param>
/// <param name="SellAt">For buys and holds: the phase it usually peaks in.</param>
/// <param name="Held">Quantity in the user's stash (exchange items only).</param>
/// <param name="UniqueKey">poe.ninja key for the unique history endpoint, when live.</param>
/// <param name="Expected">The shared headline (<see cref="Outlook.Expected"/>): what every page shows and ranks by.</param>
/// <param name="Net">The raw median after the round trip; <paramref name="WorstNet"/> the worst league after it.</param>
/// <param name="Confidence">high · medium · low.</param>
/// <param name="Vol24hDiv">Divines traded in the last 24 hours (exchange items).</param>
public sealed record DecideRowDto(
    string Key, string Kind, int? ItemId, string Name, string? BaseType, string Group, double? PriceDiv, double? PriceEx,
    string Decision, string Label, string Reason, double? MoveDiv, double? LoDiv, double? HiDiv, int? N, double? Agree, double? VsBasket,
    string? SellAt, bool Liquid, string? Liquidity, double? Held, double? HeldValueDiv, string? Suspect, string? Icon, string? UniqueKey,
    double? Expected, double? Net, double? WorstNet, string? Confidence, double? Vol24hDiv, string? Caveat = null);

public sealed record DecideCountDto(string Decision, string Label, int Count);

public sealed record LootRuleDto(string AppliesTo, string Rule, string Verdict, string Confidence, string Source);

/// <param name="MinSellDiv">The sell bar in Divines (from the profile's LootMinEx).</param>
/// <param name="PriceLeague">Where current prices come from (a live league, or past leagues at the same league day).</param>
public sealed record DecideDto(
    ContextDto Context, string From, string To, string? Horizon, double? DivVsBasket, double MinSellDiv, double ExPerDiv,
    string PriceLeague, string PriceBasis, string Summary, IReadOnlyList<DecideCountDto> Counts, IReadOnlyList<DecideRowDto> Rows,
    IReadOnlyList<LootRuleDto> Rules, DecideThresholdsDto Thresholds, DecideThresholdsDto Defaults, double? ChaosPerDiv = null)
{
    public Core.Rates Rates() => new(ExPerDiv, ChaosPerDiv);
}

/// <summary>The Decide thresholds: the sell bar in Exalted, past leagues needed, agreement share, and the rise and fall
/// (fractions) that count. <c>Defaults</c> carries the values a reset goes back to (the sell bar from the profile).</summary>
public sealed record DecideThresholdsDto(double MinSellEx, int MinLeagues, double MinAgree, double HoldMove, double FallMove, double MinVolDiv);

/// <param name="PriceDiv">Typical price per phase in Divines (median over past leagues).</param>
/// <param name="Power">Purchasing-power index per phase, 100 at the first phase with a price.</param>
/// <param name="Leagues">Past leagues behind each phase's price.</param>
public sealed record CompareSeriesDto(string Key, string Name, IReadOnlyList<double?> PriceDiv, IReadOnlyList<double?> Power, IReadOnlyList<int> Leagues);

/// <param name="Days">League day each phase is plotted at (its middle; the open last phase at day 150).</param>
/// <param name="DivPower">Purchasing power of one Divine per phase, 100 at day 0–3.</param>
public sealed record CompareDto(IReadOnlyList<string> Phases, IReadOnlyList<double> Days, IReadOnlyList<double?> DivPower, IReadOnlyList<CompareSeriesDto> Series, string Note);

/// <summary>One background data source and how current it is.</summary>
/// <param name="State">ok, behind, failing or waiting (no data yet).</param>
/// <param name="Newest">Newest data point (unix seconds).</param>
/// <param name="Every">How often it is refreshed, in words.</param>
/// <param name="Gaps">Holes in its history, in words; null when none.</param>
public sealed record DataSourceDto(string Key, string Label, string State, long? Newest, long? LastSuccess, long? LastErrorAt, string? LastError,
    string Every, string? Detail, string? Gaps);

public sealed record DataHealthDto(long Now, bool AllOk, IReadOnlyList<DataSourceDto> Sources);

// ---- Find: one search, one consolidated dossier ----

/// <summary>A searchable asset (one Decide row), for suggestions and the "other matches" list.</summary>
/// <param name="ItemLevel">For bases: the item level the reference row starts at.</param>
public sealed record LookupHitDto(string Key, string Kind, string Name, string? BaseType, string Group, double? PriceDiv, string Decision, string Label,
    string? Icon, int? ItemLevel);

/// <summary>The header of an item pasted from the game (Ctrl+C).</summary>
public sealed record LookupParsedDto(string? ItemClass, string Rarity, string Name, string? BaseType, double? StackSize, int? ItemLevel, bool Corrupted);

/// <param name="Matches">Other matches besides the one the dossier is about, best first.</param>
/// <param name="Dossier">Everything about the best match; null when nothing matched.</param>
/// <param name="Message">Why there is no dossier, and what to try.</param>
public sealed record LookupDto(string Query, LookupParsedDto? Parsed, IReadOnlyList<LookupHitDto> Matches, LookupDossierDto? Dossier, string? Message);

/// <summary>One line of the consolidated reading.</summary>
/// <param name="Topic">loot, price, stash, timing, power, store, market, patch or variants.</param>
/// <param name="Tone">good, bad, warn or info.</param>
public sealed record LookupPointDto(string Topic, string Text, string Tone);

/// <summary>Past leagues' move in Divines from the current phase to a later one (raw medians; Expected on the shared yardstick).</summary>
/// <param name="Target">The phase the context bar's span ends in (the verdict's horizon).</param>
/// <param name="Usable">Enough leagues behind it for the rules in force.</param>
public sealed record LookupMoveDto(int Phase, string Label, double? Median, double? Lo, double? Hi, int N, double Agree, double? Expected, double? WorstNet,
    string Confidence, bool Target, bool Usable);

/// <param name="Row">The Decide row: verdict, Expected and the rest, exactly as Decide shows it.</param>
/// <param name="Points">The consolidated reading, most important first.</param>
/// <param name="Loot">The Loot page's reading of it as a drop (exchange items and uniques).</param>
/// <param name="Market">Live exchange detail (exchange items), from <paramref name="MarketLeague"/>.</param>
/// <param name="Unique">Live poe.ninja row (uniques), from <paramref name="UniqueLeague"/>; other bases and corrupted ones in <paramref name="UniqueVariants"/>.</param>
/// <param name="Variants">Other Decide rows with the same name (other bases, other item levels).</param>
/// <param name="Moves">Hold from now until each later phase.</param>
/// <param name="Compare">Typical price and purchasing power per phase, with the Divine for reference.</param>
/// <param name="Store">The where-to-hold row (liquid exchange items only).</param>
/// <param name="Rules">The non-unique rules of thumb (bases and other non-unique drops).</param>
public sealed record LookupDossierDto(
    DecideRowDto Row, string Span, string? Horizon, string PriceBasis, double ExPerDiv, double MinSellDiv, double? DivVsBasket, bool Pending,
    IReadOnlyList<LookupPointDto> Points, LootEntryDto? Loot, ItemDetailDto? Market, string? MarketLeague, UniqueRowDto? Unique, string? UniqueLeague,
    IReadOnlyList<UniqueRowDto> UniqueVariants, IReadOnlyList<DecideRowDto> Variants, IReadOnlyList<LookupMoveDto> Moves, string? MovesSource,
    CompareDto? Compare, StoreRowDto? Store, IReadOnlyList<CaveatDto> Caveats, IReadOnlyList<LootRuleDto> Rules, double? StackSize, double? StackValueDiv,
    string? DivineKey, LookupAnswerDto Answer, IReadOnlyList<LookupRelatedDto> Related);

/// <summary>An item that goes with the looked-up one (Exiled Exchange 2's related-items list): <paramref name="Direction"/> is
/// leads-to (it unlocks or drops it), comes-from or with (same group). <paramref name="Key"/> opens it when the app knows it.</summary>
public sealed record LookupRelatedDto(string Direction, string Kind, string Name, string? BaseType, string? Key, double? PriceDiv, string? Decision, string? Label);

/// <summary>One point of the answer's timeline: now, then each later league phase, with the price past leagues' median move
/// projects (a prior, not a forecast).</summary>
/// <param name="Move">Median move in Divines from now (0 for now).</param>
/// <param name="Sell">The phase the answer says to sell in.</param>
/// <param name="Target">Where the context bar's span ends.</param>
/// <param name="Usable">Enough past leagues for the rules.</param>
public sealed record LookupStepDto(int Phase, string Label, bool Now, double? PriceDiv, double? LoDiv, double? HiDiv, double? Move, int N, bool Sell,
    bool Target, bool Usable);

/// <summary>A currency to convert into when selling: how well it held value over the span on the shared yardstick.</summary>
/// <param name="Better">Held value better than the item being looked up (so converting is an improvement).</param>
/// <param name="Units">How many of it the looked-up item (or your pasted stack) buys now.</param>
public sealed record LookupConvertDto(string Key, int ItemId, string Name, string? Icon, double? PriceDiv, double? Expected, double? WorstNet, int N,
    string Confidence, bool Anchor, bool Better, bool Best, double? Units);

/// <summary>The clear answer that heads the Find page.</summary>
/// <param name="Action">sell, vendor, hold (then sell at SellPhase), keep (store of wealth, no planned sale) or check.</param>
/// <param name="Where">Where it sells: exchange, players, npc or check.</param>
/// <param name="ConvertNote">What the convert list means, or why it is empty.</param>
public sealed record LookupAnswerDto(string Action, string Headline, string Why, string Where, string WhereText, string? SellPhase,
    IReadOnlyList<LookupStepDto> Timeline, string? TimelineNote, IReadOnlyList<LookupConvertDto> Convert, string? ConvertNote);

/// <summary>Stash-search strings (each ≤ 250 characters, quoted) that highlight <paramref name="Count"/> items; paste one at a
/// time into the stash search box. <paramref name="AlsoMatches"/>: other items whose name contains a fragment.</summary>
public sealed record StashSearchDto(IReadOnlyList<string> Strings, int Count, IReadOnlyList<string> Names, IReadOnlyList<string> AlsoMatches);
