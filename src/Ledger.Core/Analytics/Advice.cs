namespace Ledger.Core.Analytics;

/// <summary>What past leagues did between the current phase and the next one (from lifecycle_move).</summary>
/// <param name="Excluded">Leagues left out because one of the two phases rested on suspect data.</param>
public sealed record SeasonalPrior(string FromLabel, string ToLabel, double Median, double Lo, double Hi, int N, double Agree, int Excluded = 0);

/// <summary>What holding the item did in the permanent league over a horizon (from longterm_hold).</summary>
public sealed record HoldPrior(int HorizonD, double Median, double P10, double P90, double Hit, double NEff);

/// <summary>The item now, in the league being advised on. Null fields when the current league has no data yet.</summary>
public sealed record AdviceInput(
    int ItemId, string Name, bool IsExalted, bool IsChaos,
    double? PriceDiv, double? Chg7d, double? ZValue, double? Rsi14, double VolDivPerDay, int HoursTraded24h,
    SeasonalPrior? Seasonal, HoldPrior? Hold);

public enum AdviceSide { Buy, Sell }

/// <summary>One contribution to a pick's score, with a plain-language explanation.</summary>
public sealed record AdviceFactor(string Name, double Contribution, string Text);

/// <param name="Expected">The shared headline (<see cref="Outlook.Expected"/>) when the pick comes from Decide; shown in place
/// of exp(score) − 1 so every page shows the same number for the same item.</param>
public sealed record AdvicePick(
    int ItemId, string Name, AdviceSide Side, double Score, string Headline, double ExpectedMedian, string Horizon,
    IReadOnlyList<AdviceFactor> Factors, double? Expected = null);

/// <summary>
/// Simplified advice: a short buy list and a short sell list, from evidence the rest of the dashboard already measures.
/// <para>Every pick needs a measured prior: the lifecycle move from the current league phase to the next one (at least
/// <see cref="MinLeagues"/> past leagues, at least <see cref="MinAgree"/> of them agreeing on the direction), or, once a
/// league is past its last phase or is the permanent league, the long-term holding return. The prior's log return is
/// shrunk by how much the leagues agree and how many there are. The current market then nudges the ranking: the 7-day
/// trend (small weight) and a penalty for chasing an item that is already stretched far above its 7-day median (or
/// selling one far below it). Thin markets are left out: advice you cannot execute is worthless.</para>
/// <para>Unvalidated: the weights are hand-set, few and round, and the hit rate has not been backtested yet.</para>
/// </summary>
public static class Advice
{
    public const int MinLeagues = 3;
    public const double MinAgree = 0.6;
    public const double MinHoldNEff = 2;
    public const double TrendWeight = 0.25;
    public const double StretchWeight = 0.08;
    public const double StretchFree = 1.5;
    /// <summary>Ignore priors smaller than this (|median| as a fraction): not worth a trade after spread.</summary>
    public const double MinMove = 0.10;

    /// <summary>Hours with trades (of the last 24) an item needs before it is advised on in a live league.</summary>
    public const int MinHoursTraded24h = 18;

    /// <returns>The top buys and sells, plus the verdicts for Exalted and Chaos Orbs against the Divine, which are always
    /// shown (the cheapest and most important decision: which currency to keep your wealth in).</returns>
    public static (List<AdvicePick> Buy, List<AdvicePick> Sell, List<AdvicePick> Currency) Rank(
        IEnumerable<AdviceInput> inputs, double minVolDivPerDay, int top, bool liveMarket)
    {
        var picks = new List<AdvicePick>();
        var currency = new List<AdvicePick>();
        foreach (var x in inputs)
        {
            if (x.IsExalted || x.IsChaos)
            {
                if (Score(x, liveMarket) is { } c) currency.Add(c);
                continue;
            }
            if (x.VolDivPerDay < minVolDivPerDay || liveMarket && x.HoursTraded24h < MinHoursTraded24h) continue;
            if (Score(x, liveMarket) is { } p) picks.Add(p);
        }
        return (
            picks.Where(p => p.Side == AdviceSide.Buy).OrderByDescending(p => p.Score).Take(top).ToList(),
            picks.Where(p => p.Side == AdviceSide.Sell).OrderBy(p => p.Score).Take(top).ToList(),
            currency.OrderBy(p => p.Name).ToList());
    }

    public static AdvicePick? Score(AdviceInput x, bool liveMarket)
    {
        var factors = new List<AdviceFactor>();
        double prior;
        double median;
        string horizon;

        if (x.Seasonal is { } s && s.N >= MinLeagues && s.Agree >= MinAgree && Math.Abs(s.Median) >= MinMove)
        {
            // The same shrinkage as the shared yardstick (Outlook), so the backtested score and the shown Expected agree.
            prior = Outlook.ShrunkLog(s.Median, s.N, s.Agree);
            median = s.Median;
            horizon = $"{s.FromLabel} → {s.ToLabel}";
            factors.Add(new(Loc.T("Past leagues", "Прошлые лиги"), prior,
                Loc.T($"{Pct(s.Median)} median from {s.FromLabel} to {s.ToLabel}; {Agree(s.Agree, s.N)} leagues agree; worst..best {Pct(s.Lo)}..{Pct(s.Hi)}",
                    $"медиана {Pct(s.Median)} от фазы «{s.FromLabel}» до «{s.ToLabel}»; согласны {Agree(s.Agree, s.N)} лиг; худшая..лучшая {Pct(s.Lo)}..{Pct(s.Hi)}") +
                (s.Excluded > 0 ? Loc.T($"; {s.Excluded} league(s) left out for suspect data",
                    $"; {s.Excluded} {Loc.Plural(s.Excluded, "лига исключена", "лиги исключены", "лиг исключено")} из-за подозрительных данных") : "")));
        }
        else if (x.Hold is { } h && h.NEff >= MinHoldNEff && Math.Abs(h.Median) >= MinMove / 2)
        {
            var conf = Math.Abs(2 * h.Hit - 1) * h.NEff / (h.NEff + 2);
            prior = Clamp(Math.Log(1 + h.Median), 1.5) * conf;
            median = h.Median;
            horizon = Loc.T($"next {h.HorizonD} days", $"следующие {h.HorizonD} {Loc.Plural(h.HorizonD, "день", "дня", "дней")}");
            factors.Add(new(Loc.T("Permanent league", "Постоянная лига"), prior,
                Loc.T($"{Pct(h.Median)} median over {h.HorizonD}d holds; rose in {h.Hit:P0} of windows; bad case {Pct(h.P10)}",
                    $"медиана {Pct(h.Median)} при удержании {h.HorizonD} д; рост в {h.Hit:P0} окон; плохой случай {Pct(h.P10)}")));
        }
        else return null;

        if (Math.Abs(prior) < 0.02) return null;
        var side = prior > 0 ? AdviceSide.Buy : AdviceSide.Sell;
        var score = prior;

        if (liveMarket && x.Chg7d is { } c7)
        {
            var t = TrendWeight * Clamp(Math.Log(1 + c7), 1);
            score += t;
            factors.Add(new(Loc.T("7-day trend", "Тренд за 7 дней"), t, Loc.T($"{Pct(c7)} over the last 7 days", $"{Pct(c7)} за последние 7 дней")));
        }
        if (liveMarket && x.ZValue is { } z && Math.Abs(z) > StretchFree)
        {
            // Buying right after a spike (or selling into a crash) is the classic way to lose: lean against it.
            var st = -StretchWeight * (Math.Min(Math.Abs(z), 5) - StretchFree) * Math.Sign(z);
            score += st;
            var rsi = x.Rsi14 is { } r ? $", RSI {r:F0}" : "";
            factors.Add(new(Loc.T("Stretch", "Отрыв"), st, Loc.T($"{z:+0.0;-0.0}σ {(z > 0 ? "above" : "below")} its 7-day median{rsi}",
                $"{z:+0.0;-0.0}σ {(z > 0 ? "выше" : "ниже")} своей медианы за 7 дней{rsi}")));
        }

        // The current market can weaken a pick but must not flip it: the prior decides the side.
        if (side == AdviceSide.Buy && score <= 0.02 || side == AdviceSide.Sell && score >= -0.02) return null;
        return new AdvicePick(x.ItemId, x.Name, side, score, Headline(x, side, median, horizon, score), median, horizon, factors);
    }

    private static string Headline(AdviceInput x, AdviceSide side, double median, string horizon, double score)
    {
        // The expected move is the median shrunk for few or disagreeing leagues: say both, so the numbers never look contradictory.
        var counted = Math.Exp(score) - 1;
        var shrunk = Math.Abs(counted - median) >= 0.05
            ? Loc.T($"; counted as {Pct(counted)} after allowing for few or disagreeing leagues", $"; учтено как {Pct(counted)} с поправкой на малое число лиг или их разногласие")
            : "";
        if (x.IsExalted)
            return side == AdviceSide.Sell
                ? Loc.T($"Convert spare Exalted Orbs to Divines (Ex historically {Pct(median)} vs Div, {horizon})",
                    $"Обменяйте лишние Exalted Orb на Divine (исторически Ex {Pct(median)} к Div, {horizon})")
                : Loc.T($"Hold Exalted Orbs rather than Divines (Ex historically {Pct(median)} vs Div, {horizon})",
                    $"Держите Exalted Orb, а не Divine (исторически Ex {Pct(median)} к Div, {horizon})");
        if (x.IsChaos)
            return side == AdviceSide.Sell
                ? Loc.T($"Convert spare Chaos Orbs to Divines ({Pct(median)} vs Div, {horizon})", $"Обменяйте лишние Chaos Orb на Divine ({Pct(median)} к Div, {horizon})")
                : Loc.T($"Keep Chaos Orbs ({Pct(median)} vs Div, {horizon})", $"Оставьте Chaos Orb ({Pct(median)} к Div, {horizon})");
        return side == AdviceSide.Buy
            ? Loc.T($"Buy / hold: historically {Pct(median)} in Div, {horizon}{shrunk}", $"Купить / держать: исторически {Pct(median)} в Div, {horizon}{shrunk}")
            : Loc.T($"Sell if you hold it: historically {Pct(median)} in Div, {horizon}{shrunk}", $"Продайте, если держите: исторически {Pct(median)} в Div, {horizon}{shrunk}");
    }

    private static double Clamp(double v, double lim) => Math.Max(-lim, Math.Min(lim, v));
    private static string Pct(double v) => v.ToString("+0%;-0%;0%", System.Globalization.CultureInfo.InvariantCulture);
    private static string Agree(double agree, int n) => $"{Math.Round(agree * n)}/{n}";
}
