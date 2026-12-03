namespace Ledger.App.Api;

// All timestamps are unix seconds (UTC). The dashboard converts to Asia/Tbilisi for display.
// Prices: "Div" = Divine Orbs, "Ex" = Exalted Orbs, "Chaos" = Chaos Orbs.

public sealed record StatusDto(
    string Realm,
    long? NewestHour,
    long RawOk,
    long RawMissing,
    long RawError,
    long ExpectedHours,
    double BackfillPercent,
    long ServerTime);

public sealed record LeagueDto(
    int Id,
    string Name,
    string Kind,
    bool Hardcore,
    long? Start,
    long? FirstHour,
    long? LastHour,
    bool Active,
    bool IsDefault,
    long? End = null);

public sealed record AnchorDto(string Name, double? Value, double? Chg24h, string Unit);

public sealed record ItemRowDto(
    int ItemId,
    string Name,
    string Path,
    string Category,
    bool Mapped,
    long Hour,
    double PriceDiv,
    double PriceEx,
    double? Chg1h,
    double? Chg24h,
    double? Chg7d,
    double Vol24hDiv,
    double Vol24hEx,
    long Vol24hItem,
    int HoursTraded24h,
    long Stock,
    double? StockChg24h,
    double? ZValue,
    double? Rsi14,
    double Confidence,
    bool PricedInEx,
    double[] Spark);

public sealed record OverviewDto(
    LeagueDto League,
    long? AsOf,
    long? AgeHours,
    IReadOnlyList<AnchorDto> Anchors,
    string Window,
    IReadOnlyList<string> Windows,
    double MinVolDivPerDay,
    IReadOnlyList<MoverRowDto> Gainers,
    IReadOnlyList<MoverRowDto> Losers,
    IReadOnlyList<MoverRowDto> VolumeLeaders);

/// <summary>An overview mover over the selected window: change and traded value are for that window.</summary>
public sealed record MoverRowDto(
    int ItemId,
    string Name,
    string Category,
    double PriceDiv,
    double PriceEx,
    double? Change,
    double VolDiv,
    int HoursTraded,
    bool PricedInEx,
    double[] Spark);

public sealed record PointDto(long T, double V);

public sealed record EnvelopePointDto(long AgeH, double Median, double Lo, double Hi, int N);

public sealed record LeagueSeriesDto(int LeagueId, string League, IReadOnlyList<PointDto> Points);

/// <summary>A series for one league by league age, with the past-league envelope and the past leagues themselves.</summary>
public sealed record CurveDto(
    string Series,
    long? AgeNowH,
    IReadOnlyList<PointDto> Current,
    IReadOnlyList<EnvelopePointDto> Envelope,
    IReadOnlyList<LeagueSeriesDto> PastLeagues);

public sealed record CandleDto(long T, double O, double H, double L, double C, long VolItem, double VolEx, long Stock);

public sealed record StatPointDto(long T, double Price, double? Ma24h, double? Ma7d, double? Rsi14, double? ZValue);

public sealed record QuoteDto(int QuoteId, string Quote, long Hour, double Vwap, double BandLo, double BandHi, long VolItem24h, long Stock);

public sealed record ItemDetailDto(
    ItemRowDto Row,
    string? ImageUrl,
    long FirstSeen,
    string PricedIn,
    IReadOnlyList<QuoteDto> Quotes);

// ---- Lifecycle: how items behaved over league age in past leagues ----

public sealed record PhaseDto(int Index, string Label, int FromDay, int? ToDay);

/// <summary>Level in a phase across leagues. Index 100 = the item's own median over that league.</summary>
public sealed record PhaseLevelDto(int Phase, double MedianIdx, double LoIdx, double HiIdx, double MedianDiv, double MedianEx, int N);

/// <summary>Return of holding from one phase to a later one: median, worst and best league; Agree = share of leagues with the
/// median's sign. <paramref name="Expected"/> is the shared yardstick every page shows (<see cref="Ledger.Core.Analytics.Outlook"/>).</summary>
public sealed record PhaseMoveDto(int From, int To, double MedianDiv, double LoDiv, double HiDiv, double MedianEx, double LoEx, double HiEx, int N, double Agree,
    int Excluded, double Expected, string Confidence)
{
    /// <param name="divine">The Divine itself: the yardstick, Expected 0 (no switch, no cost).</param>
    public static PhaseMoveDto Of(int from, int to, double md, double lo, double hi, double me, double loEx, double hiEx, int n, double agree, int excluded,
        bool divine = false)
    {
        var o = divine ? Ledger.Core.Analytics.Outlook.Divine(n) : Ledger.Core.Analytics.Outlook.From(md, lo, hi, n, agree);
        return new(from, to, md, lo, hi, me, loEx, hiEx, n, agree, excluded, o.Expected, o.Confidence);
    }
}

public sealed record LifecycleRowDto(
    int ItemId, string Name, string Category, int NLeagues, double TypicalVolDivPerDay, bool PricedInEx,
    int? PeakPhase, int? TroughPhase,
    IReadOnlyList<PhaseLevelDto> Levels, IReadOnlyList<PhaseMoveDto> Moves);

public sealed record LifecycleDto(
    bool Hardcore,
    IReadOnlyList<PhaseDto> Phases,
    IReadOnlyList<string> Leagues,
    string? CurrentLeague,
    double? CurrentAgeDays,
    int? CurrentPhase,
    IReadOnlyList<LifecycleRowDto> Items);

public sealed record LeaguePhaseValueDto(int Phase, double PriceDiv, double PriceEx, double VolDiv, int HoursTraded, string? Suspect = null);

public sealed record LeagueLifecycleDto(int LeagueId, string League, long Start, IReadOnlyList<LeaguePhaseValueDto> Values);

/// <summary>Row is null when the item has no history in past leagues (then PerLeague is empty).</summary>
/// <summary>One league's daily price of an item. <paramref name="Index"/> is the price against the league's own start
/// level (median of its first traded days), null when the start did not trade enough.</summary>
public sealed record LeagueCurveDto(int LeagueId, string League, bool Current, long Start, double? StartLevelDiv, IReadOnlyList<CurvePointDto> Points);

public sealed record CurvePointDto(int Day, double PriceDiv, double PriceEx, double? Index, int HoursTraded);

/// <summary>League overlay: every league's daily curve (current league flagged) and the band of past leagues
/// (median and min..max of the index by league day). <paramref name="Today"/> is the current league's day, if live.</summary>
public sealed record LeagueCurvesDto(int ItemId, string Name, double? Today, IReadOnlyList<LeagueCurveDto> Leagues, IReadOnlyList<BandPointDto> Band);

public sealed record BandPointDto(int Day, double Median, double Lo, double Hi, int N);

public sealed record LifecycleItemDto(LifecycleRowDto? Row, IReadOnlyList<PhaseDto> Phases, IReadOnlyList<LeagueLifecycleDto> PerLeague);

// ---- Long term: holding items in a permanent league (Standard) ----

public sealed record HoldDto(int HorizonD, int Windows, double NEff, double MedDiv, double P10Div, double P90Div, double HitDiv, double? MedEx, double? HitEx, double? MedChaos);

public sealed record EventEffectDto(string Kind, int Events, double MedDiv, double LoDiv, double HiDiv, double Agree);

public sealed record LongTermRowDto(
    int ItemId, string Name, string Category, bool PricedInEx,
    long FirstDay, long LastDay, int DaysTraded,
    double? CagrDiv, double? CagrEx, double? AnnVol, double? MaxDrawdown, double? MedVolDivPerDay, double? LastDiv, double? LastEx,
    IReadOnlyList<HoldDto> Holds, IReadOnlyList<EventEffectDto> Events);

public sealed record LeagueMarkerDto(string League, long T);

public sealed record LongTermDto(
    LeagueDto? League,
    string Segment,
    IReadOnlyList<string> Segments,
    IReadOnlyList<int> Horizons,
    IReadOnlyList<LeagueMarkerDto> LeagueStarts,
    IReadOnlyList<LeagueMarkerDto> LeagueEnds,
    IReadOnlyList<LongTermRowDto> Items);

public sealed record AdviceFactorDto(string Name, double Contribution, string Text);

public sealed record AdvicePickDto(
    int ItemId, string Name, string Category, double Score, string Headline, double ExpectedMedian, string Horizon,
    double? PriceDiv, double? PriceEx, double VolDivPerDay, IReadOnlyList<AdviceFactorDto> Factors);

/// <summary>Simplified advice for one league: a few things to buy and a few to sell, each with the evidence behind it.</summary>
/// <summary>
/// Track record of one kind of prediction over one span, from the cross-league backtest: each past league predicted
/// from the others (mode "loo") or from earlier leagues only ("forward"), then checked. Errors are actual ÷ predicted − 1:
/// <paramref name="ErrP10"/>..<paramref name="ErrP90"/> is where 80% of outcomes landed relative to the prediction.
/// <paramref name="Summary"/> says it in one or two sentences.
/// </summary>
public sealed record AccuracyDto(
    string Kind, string Mode, string From, string To, int Predictions, int Leagues,
    double? DirectionHit, int Confident, double? ConfidentHit, double? Coverage,
    double? ErrP10, double? ErrMedian, double? ErrP90, double? MedianAbsError,
    int Buys, double? BuyHit, double? BuyMedianGain, double? BuyWorstGain,
    int Sells, double? SellHit, double? SellMedianSaved, int CurrencyCalls, double? CurrencyHit,
    int HoldSwitches, int HoldSwitchWins, double? HoldSwitchMedianNet, string Summary);

/// <summary>The whole backtest: every (kind, mode, span) plus "all spans" rows (From = To = "all").</summary>
public sealed record BacktestDto(long? ComputedAt, IReadOnlyList<string> Leagues, string Method, IReadOnlyList<AccuracyDto> Spans);

/// <summary>One prediction for one item in one past league, checked: the prior (from the other leagues) against what happened.</summary>
public sealed record TrackPointDto(string League, string From, string To, double Predicted, double Lo, double Hi, int N, double Agree,
    double Actual, bool Confident, bool DirectionRight, bool InRange, double Error);

/// <summary>An item's own track record: every checked prediction, a summary per span, and the advice picks made on it.</summary>
public sealed record ItemTrackDto(string Kind, string Name, IReadOnlyList<TrackPointDto> Points, IReadOnlyList<AccuracyDto> BySpan,
    IReadOnlyList<TrackPickDto> Picks);

public sealed record TrackPickDto(string League, string From, string To, string List, string Side, double Expected, double Actual, double Gain, bool Hit);

public sealed record AdviceDto(
    LeagueDto League,
    string Mode,
    double AgeDays,
    string? Horizon,
    string Basis,
    IReadOnlyList<string> BasisLeagues,
    double MinVolDivPerDay,
    IReadOnlyList<AdvicePickDto> Currency,
    IReadOnlyList<AdvicePickDto> Buy,
    IReadOnlyList<AdvicePickDto> Sell,
    AccuracyDto? Accuracy = null);
