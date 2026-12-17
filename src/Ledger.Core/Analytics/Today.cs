namespace Ledger.Core.Analytics;

public enum ActionKind { Sell, Convert, Buy }

/// <summary>The current market for one item, in the advised league.</summary>
public sealed record MarketQuote(int ItemId, string Name, double PriceDiv, double VolDivPerDay);

public sealed record Holding(int ItemId, double Qty);

/// <summary>One thing to do this session, with the expected Div gain that ranks it.</summary>
/// <param name="Qty">Units to give (sell/convert) or to get (buy).</param>
/// <param name="PriceDiv">Current price per unit in Div (hourly data, at least an hour old).</param>
/// <param name="ExpectedGainDiv">Expected Div gained (buy) or loss avoided (sell/convert) by the horizon, after costs.</param>
public sealed record TodayAction(
    ActionKind Kind, int ItemId, string Name, double Qty, double PriceDiv, double ValueDiv, double ExpectedGainDiv,
    double ExpectedMove, string Horizon, string Instruction, string SkipIf, string Why, IReadOnlyList<AdviceFactor> Factors);

/// <summary>A pick the player cannot act on yet (does not hold it, or not enough capital): shown as "watch".</summary>
public sealed record WatchItem(int ItemId, string Name, AdviceSide Side, double ExpectedMove, string Horizon, string Why);

/// <summary>The "where to hold" answer (<see cref="StoreOfValue.Best"/>) when it is not the Divine.</summary>
/// <param name="Expected">The shared yardstick (<see cref="Outlook.Expected"/>): change against holding Divines to the horizon,
/// shrunk for few leagues, after switching costs (what is left of it in a live league).</param>
/// <param name="WorstNet">The worst past league's change, after switching costs: what picked it.</param>
public sealed record HoldTarget(int ItemId, string Name, double Expected, double WorstNet, int Leagues, string Horizon, string Why);

public sealed record TodayPlan(double WealthDiv, int HoldingsCount, IReadOnlyList<TodayAction> Actions, IReadOnlyList<WatchItem> Watch,
    IReadOnlyList<string> Notes);

/// <summary>
/// The decision model behind the Today page: turns ranked picks (<see cref="Advice"/>), the player's holdings and
/// profile into a few concrete actions, ranked by expected Div gained per action. Pure.
/// <para>Expected move = exp(score) − 1, where the score is Advice's shrunk log return. Costs: a round trip on the
/// exchange loses roughly the spread; we charge <see cref="SellCost"/> on sells and <see cref="BuyCost"/> on buys
/// (buy now and sell later). Size is capped at <see cref="MaxVolumeShare"/> of a day's traded volume, so the order can
/// actually fill near the quoted price. Unvalidated: costs and caps are round, hand-set numbers.</para>
/// </summary>
public static class Today
{
    public const double SellCost = 0.015;
    public const double BuyCost = 0.03;
    public const double MaxVolumeShare = 0.10;
    /// <summary>No buys below this wealth (design.md: no store-of-value buying on tiny capital).</summary>
    public const double MinWealthForBuysDiv = 20;
    /// <summary>At most this share of wealth goes into one bought item.</summary>
    public const double MaxPositionShare = 0.20;
    /// <summary>Actions worth less than this (in Div) are not worth the player's time.</summary>
    public const double MinGainDiv = 0.05;
    /// <summary>The same two lines when Exalted is the unit. Not converted from Divines: that view is for the campaign, where
    /// the whole purse is a few dozen Ex and 5000 Ex would never be reached. Hand-set, like the others.</summary>
    public const double MinWealthForBuysEx = 100;
    public const double MinGainEx = 1;
    /// <summary>The Chaos view's bars: a Chaos is worth about ten Exalts early on, so the Ex bars divided by ten. Hand-set.</summary>
    public const double MinWealthForBuysChaos = 10;
    public const double MinGainChaos = 0.1;

    public static TodayPlan Plan(
        PlayerProfile profile,
        IReadOnlyList<AdvicePick> buys, IReadOnlyList<AdvicePick> sells, IReadOnlyList<AdvicePick> currency,
        IReadOnlyDictionary<int, MarketQuote> market, IReadOnlyList<Holding> holdings,
        int divineId, int? exaltedId, double exPerDiv, HoldTarget? hold = null, int? chaosId = null)
    {
        var yardstick = Unit.IsEx && exaltedId is { } exId ? exId : Unit.IsChaos && chaosId is { } chId ? chId : divineId;
        var (minWealth, minGain) = Unit.IsEx ? (MinWealthForBuysEx, MinGainEx) : Unit.IsChaos ? (MinWealthForBuysChaos, MinGainChaos) : (MinWealthForBuysDiv, MinGainDiv);
        var notes = new List<string>();
        var held = holdings.Where(h => h.Qty > 0).GroupBy(h => h.ItemId).ToDictionary(g => g.Key, g => g.Sum(h => h.Qty));
        double PriceOf(int id) => id == yardstick ? 1 : market.TryGetValue(id, out var q) ? q.PriceDiv : 0;
        var wealth = held.Sum(kv => kv.Value * PriceOf(kv.Key));
        var unpriced = held.Keys.Count(id => PriceOf(id) <= 0);
        if (unpriced > 0) notes.Add(Loc.T($"{unpriced} held item(s) have no current price and are left out of your wealth.",
            $"У {unpriced} {Loc.Plural(unpriced, "предмета", "предметов", "предметов")} из запасов нет текущей цены, они не входят в капитал."));

        if (profile.Objective == Objective.Burn)
        {
            notes.Add(BurnNote);
            return new(wealth, held.Count, [], [], notes);
        }

        var actions = new List<TodayAction>();
        var watch = new List<WatchItem>();

        // Sells: anything held that history says loses value by the horizon.
        foreach (var p in sells.Concat(currency.Where(c => c.Side == AdviceSide.Sell)))
        {
            var move = Math.Exp(p.Score) - 1;
            var shown = p.Expected ?? move;
            if (!held.TryGetValue(p.ItemId, out var qty) || !market.TryGetValue(p.ItemId, out var q) || q.PriceDiv <= 0)
            {
                watch.Add(new(p.ItemId, p.Name, AdviceSide.Sell, shown, p.Horizon, p.Headline));
                continue;
            }
            var isEx = p.ItemId == exaltedId;
            var give = isEx ? Math.Max(0, qty - profile.ExReserve) : qty;
            give = Math.Min(give, Cap(q));
            if (give <= 0) continue;
            var value = give * q.PriceDiv;
            var gain = value * -move - value * SellCost;
            if (gain < minGain) continue;
            var kind = isEx || p.ItemId == divineId ? ActionKind.Convert : ActionKind.Sell;
            var reserve = isEx ? Loc.T($" (keeping {profile.ExReserve:0} Ex for small trades)", $" (оставив {profile.ExReserve:0} Ex на мелкие сделки)") : "";
            actions.Add(new(kind, p.ItemId, p.Name, Math.Floor(give), q.PriceDiv, value, gain, shown, p.Horizon,
                Loc.T($"{(kind == ActionKind.Convert ? "Convert" : "Sell")} {Math.Floor(give):0} × {p.Name} → {Unit.One} at ≈ {Fmt(q.PriceDiv)} {Unit.Short} each{reserve}",
                    $"{(kind == ActionKind.Convert ? "Обменяйте" : "Продайте")} {Math.Floor(give):0} × {p.Name} → {Unit.One} по ≈ {Fmt(q.PriceDiv)} {Unit.Short} за штуку{reserve}"),
                Loc.T($"skip if the best offer in game is below {Fmt(q.PriceDiv * 0.9)} {Unit.Short} (the market moved since this hour)",
                    $"пропустите, если лучшее предложение в игре ниже {Fmt(q.PriceDiv * 0.9)} {Unit.Short} (рынок сдвинулся за этот час)"),
                p.Headline, p.Factors));
        }

        // Buys: only with enough capital, never in 'preserve' mode, sized by wealth and liquidity.
        double Spare(int id) => id == exaltedId ? Math.Max(0, held.GetValueOrDefault(id) - profile.ExReserve) : held.GetValueOrDefault(id);
        var liquid = !Unit.IsDiv
            ? new[] { (int?)divineId, exaltedId, Unit.IsChaos ? chaosId : null }.OfType<int>().Distinct().Sum(id => Spare(id) * PriceOf(id))
            : held.GetValueOrDefault(divineId)
                     + (exaltedId is { } ex && exPerDiv > 0 ? Math.Max(0, held.GetValueOrDefault(ex) - profile.ExReserve) / exPerDiv : 0);
        var canBuy = profile.Objective == Objective.Accumulate && wealth >= minWealth;
        if (profile.Objective == Objective.Accumulate && !canBuy && buys.Count > 0 && held.Count > 0)
            notes.Add(Loc.T($"Buys start once your wealth reaches {minWealth:0} {Unit.Short}; until then, keep what you loot and follow the sells.",
                $"Покупки начнутся, когда капитал достигнет {minWealth:0} {Unit.Short}; до тех пор оставляйте добычу и следуйте советам по продаже."));
        foreach (var p in buys)
        {
            var move = Math.Exp(p.Score) - 1;
            var shown = p.Expected ?? move;
            if (!canBuy || !market.TryGetValue(p.ItemId, out var q) || q.PriceDiv <= 0 || liquid <= 0)
            {
                watch.Add(new(p.ItemId, p.Name, AdviceSide.Buy, shown, p.Horizon, p.Headline));
                continue;
            }
            var budget = Math.Min(wealth * MaxPositionShare, liquid);
            var qty = Math.Floor(Math.Min(budget / q.PriceDiv, Cap(q)));
            if (qty < 1) continue;
            var cost = qty * q.PriceDiv;
            var gain = cost * move - cost * BuyCost;
            if (gain < minGain) continue;
            actions.Add(new(ActionKind.Buy, p.ItemId, p.Name, qty, q.PriceDiv, cost, gain, shown, p.Horizon,
                BuyText(qty, p.Name, q.PriceDiv, cost),
                Loc.T($"skip if the best ask in game is above {Fmt(q.PriceDiv * 1.1)} {Unit.Short}", $"пропустите, если лучшая цена продажи в игре выше {Fmt(q.PriceDiv * 1.1)} {Unit.Short}"),
                p.Headline, p.Factors));
        }

        // Where to hold: move part of the idle Divines into the item that beat holding them in every past league. The
        // gain is the median after switching costs; the size is capped like any buy, minus what is already held of it.
        if (hold is not null && hold.ItemId != yardstick && hold.Expected > 0)
        {
            var heldValue = held.GetValueOrDefault(hold.ItemId) * PriceOf(hold.ItemId);
            // Unlike speculative buys this is about preserving value, so 'preserve' gets it too (burn returned above).
            var canHold = wealth >= minWealth;
            if (!canHold || !market.TryGetValue(hold.ItemId, out var q) || q.PriceDiv <= 0 || liquid <= 0)
                watch.Add(new(hold.ItemId, hold.Name, AdviceSide.Buy, hold.Expected, hold.Horizon, hold.Why));
            else
            {
                var budget = Math.Min(wealth * MaxPositionShare - heldValue, liquid);
                var qty = Math.Floor(Math.Min(budget / q.PriceDiv, Cap(q)));
                var cost = qty * q.PriceDiv;
                var gain = cost * hold.Expected;
                if (qty >= 1 && gain >= minGain)
                {
                    actions.RemoveAll(a => a.ItemId == hold.ItemId && a.Kind == ActionKind.Buy && a.ExpectedGainDiv <= gain);
                    if (!actions.Any(a => a.ItemId == hold.ItemId))
                        actions.Add(new(ActionKind.Convert, hold.ItemId, hold.Name, qty, q.PriceDiv, cost, gain, hold.Expected, hold.Horizon,
                            MoveText(cost, qty, hold.Name, q.PriceDiv),
                            Loc.T($"skip if the best ask in game is above {Fmt(q.PriceDiv * 1.1)} {Unit.Short}, or if you need the {Unit.Plural} for gear before {hold.Horizon}",
                                $"пропустите, если лучшая цена продажи в игре выше {Fmt(q.PriceDiv * 1.1)} {Unit.Short} или если {Unit.One} нужны на снаряжение раньше горизонта ({hold.Horizon})"),
                            hold.Why,
                            [new(Loc.T("Where to hold", "Где хранить"), Math.Log(1 + hold.Expected),
                                Loc.T($"beat holding {Unit.Plural} in all {hold.Leagues} past leagues; worst {Pct(hold.WorstNet)} after switching costs, expected {Pct(hold.Expected)}",
                                    $"лучше {Unit.One} во всех прошлых лигах ({hold.Leagues}); худшая {Pct(hold.WorstNet)} после стоимости перехода, ожидаемое {Pct(hold.Expected)}"))]));
                }
            }
        }

        var top = actions.OrderByDescending(a => a.ExpectedGainDiv).Take(Math.Max(1, profile.ActionsPerSession)).ToList();
        // Buys spend the same liquid Div: if several made the cut, scale them down to what is actually available.
        bool Spends(TodayAction a) => a.Kind == ActionKind.Buy || hold is not null && a.Kind == ActionKind.Convert && a.ItemId == hold.ItemId;
        var buyCost = top.Where(Spends).Sum(a => a.ValueDiv);
        if (buyCost > liquid && buyCost > 0)
        {
            var f = liquid / buyCost;
            top = top.Select(a =>
            {
                if (!Spends(a)) return a;
                var qty = Math.Floor(a.Qty * f);
                var cost = qty * a.PriceDiv;
                return a with
                {
                    Qty = qty, ValueDiv = cost, ExpectedGainDiv = a.ExpectedGainDiv * f,
                    Instruction = a.Kind == ActionKind.Buy ? BuyText(qty, a.Name, a.PriceDiv, cost) : MoveText(cost, qty, a.Name, a.PriceDiv),
                };
            }).Where(a => a.Qty >= 1).ToList();
        }
        if (held.Count == 0) notes.Add(EnterHoldingsNote);
        else if (top.Count == 0) notes.Add(Loc.T("Nothing worth doing right now: hold what you have.", "Сейчас ничего делать не стоит: держите то, что есть."));

        var acted = top.Select(a => a.ItemId).ToHashSet();
        return new(wealth, held.Count, top,
            watch.Where(w => !acted.Contains(w.ItemId)).OrderByDescending(w => Math.Abs(w.ExpectedMove)).DistinctBy(w => w.ItemId).Take(8).ToList(), notes);
    }

    /// <summary>The note when nothing is held (callers may drop it, e.g. before launch).</summary>
    public static string EnterHoldingsNote => Loc.T("Enter your holdings (Stash page or Telegram) to get concrete actions; until then this is a watch list.",
        "Введите свои запасы (страница «Тайник» или Telegram), чтобы получить конкретные действия; пока это список наблюдения.");

    /// <summary>The note in burn mode (pages with their own burn banner drop it).</summary>
    public static string BurnNote => Loc.T("Objective is 'burn': no trading suggestions. Spend on your character; switch back to 'accumulate' in Settings.",
        "Цель «трата»: торговых советов нет. Тратьте на персонажа; вернуть «накопление» можно в настройках.");

    private static string BuyText(double qty, string name, double price, double cost) =>
        Loc.T($"Buy {qty:0} × {name} at ≈ {Fmt(price)} {Unit.Short} each ({Fmt(cost)} {Unit.Short})", $"Купите {qty:0} × {name} по ≈ {Fmt(price)} {Unit.Short} за штуку ({Fmt(cost)} {Unit.Short})");

    private static string MoveText(double cost, double qty, string name, double price) =>
        Loc.T($"Move {Fmt(cost)} {Unit.Short} into {qty:0} × {name} at ≈ {Fmt(price)} {Unit.Short} each (where to hold your wealth)",
            $"Переложите {Fmt(cost)} {Unit.Short} в {qty:0} × {name} по ≈ {Fmt(price)} {Unit.Short} за штуку (где хранить капитал)");

    private static string Pct(double v) => v.ToString("+0%;-0%;0%", System.Globalization.CultureInfo.InvariantCulture);

    private static double Cap(MarketQuote q) => q.PriceDiv > 0 ? MaxVolumeShare * q.VolDivPerDay / q.PriceDiv : 0;

    private static string Fmt(double v) =>
        v.ToString(v >= 100 ? "0" : v >= 1 ? "0.##" : v >= 0.01 ? "0.###" : "0.#####", System.Globalization.CultureInfo.InvariantCulture);
}
