using System.Globalization;

namespace Ledger.Core.Analytics;

public enum AssetKind { Currency, Unique, Base }

/// <summary>
/// What to do with an asset. The order is the display order.
/// <list type="bullet">
/// <item><see cref="Buy"/>: buy with Divines now, sell at <see cref="AssetDecision.SellPhase"/>.</item>
/// <item><see cref="SellNow"/>: sell to players (or convert to Divines) now; it usually falls.</item>
/// <item><see cref="SellLater"/>: keep it, sell around <see cref="AssetDecision.SellPhase"/>; it usually rises first.</item>
/// <item><see cref="Store"/>: where wealth sits between trades: what loses the least purchasing power.</item>
/// <item><see cref="Sell"/>: worth selling, but no edge either way: sell when convenient and hold Divines.</item>
/// <item><see cref="Check"/>: no trustworthy price (too few listings, a non-unique judged by its mods): check by hand.</item>
/// <item><see cref="Vendor"/>: not worth a player trade (below the sell bar or no demand).</item>
/// </list>
/// </summary>
public enum Decision { Buy, SellNow, SellLater, Store, Sell, Check, Vendor }

/// <summary>Past leagues' change of an asset's price in Divines from the current phase to a later one.</summary>
/// <param name="Agree">Share of leagues agreeing with the median's sign.</param>
public sealed record AssetPrior(double Median, double Lo, double Hi, int N, double Agree);

/// <summary>Anything the player can hold: an exchange item, a unique, or a non-unique base (no price).</summary>
/// <param name="Key">Stable key: "c:&lt;item id&gt;" for exchange items, "u:&lt;name&gt;|&lt;base&gt;" for uniques, "b:&lt;base&gt;" for bases.</param>
/// <param name="PriceDiv">Current price per unit in Divines; null when unknown (bases).</param>
/// <param name="Liquid">Can be bought and sold in size now (exchange volume, or enough listings for a unique).</param>
/// <param name="Suspect">Why the current price is not trusted, or null.</param>
/// <param name="StaleHistory">A patch made its history stale: no buy calls on it.</param>
/// <param name="Moves">To-phase index → past leagues' move in Divines from the current phase.</param>
/// <param name="Fixed">A verdict decided elsewhere (static base table), with its reason.</param>
public sealed record Asset(
    string Key, AssetKind Kind, int? ItemId, string Name, string Group, double? PriceDiv, bool Liquid, bool Anchor,
    string? Suspect, bool StaleHistory, IReadOnlyDictionary<int, AssetPrior> Moves, (Decision Decision, string Reason)? Fixed = null);

/// <param name="FromPhase">The current lifecycle phase.</param>
/// <param name="TargetPhase">The phase holding the player's horizon (or the next phase when the horizon is inside this one).</param>
/// <param name="DivVsBasket">Divines' change in purchasing power over the same span (median over past leagues); null when unknown.</param>
/// <param name="MinSellDiv">The sell bar: below it a drop is not worth a player trade.</param>
/// <param name="DivineKey">The Divine Orb's key: the yardstick, always a store of value.</param>
/// <param name="StoreKey">The asset that held value better than Divines (from <see cref="StoreOfValue.Best"/>); null when nothing did.</param>
/// <param name="Rules">The thresholds; <see cref="DecideRules.Default"/> unless the player moved them.</param>
/// <param name="StoreName">The name of <paramref name="StoreKey"/>'s asset, for the Divine's reason.</param>
public sealed record DecideInput(int FromPhase, int TargetPhase, double? DivVsBasket, double MinSellDiv, double ExPerDiv, string DivineKey, string? StoreKey,
    DecideRules? Rules = null, string? StoreName = null, double? ChaosPerDiv = null)
{
    public DecideRules R => Rules ?? DecideRules.Default;
    public Rates Rates => new(ExPerDiv, ChaosPerDiv);
}

/// <summary>The thresholds behind the verdicts, shared by every page (one set, kept in the player's profile). Players can
/// move every one of them (down to zero) from Settings or the rules bar.</summary>
/// <param name="MinLeagues">Past leagues a prior needs.</param>
/// <param name="MinAgree">Share of leagues that must move the same way as the median.</param>
/// <param name="HoldMove">A rise worth holding for, after the cost of selling later.</param>
/// <param name="FallMove">A fall worth selling ahead of.</param>
/// <param name="MinVolDiv">Divines traded per day an exchange item needs to count as liquid (buyable and sellable in size).</param>
public sealed record DecideRules(int MinLeagues, double MinAgree, double HoldMove, double FallMove, double MinVolDiv = Decide.MinVolDiv)
{
    public static DecideRules Default { get; } = new(Decide.MinLeagues, Decide.MinAgree, Decide.HoldMove, Decide.FallMove, Decide.MinVolDiv);

    /// <summary>Clamped to sane ranges (a prior always needs at least one league).</summary>
    public DecideRules Clamp() => new(Math.Clamp(MinLeagues, 1, 20), Math.Clamp(MinAgree, 0, 1), Math.Clamp(HoldMove, 0, 10), Math.Clamp(FallMove, 0, 1),
        double.IsFinite(MinVolDiv) ? Math.Clamp(MinVolDiv, 0, 1e6) : Decide.MinVolDiv);
}

/// <param name="ToHorizon">The move to the target phase, when there is a usable one.</param>
/// <param name="VsBasket">Expected change in purchasing power to the target phase: the asset's move in Divines combined with the
/// Divine's own change against everything else. Comparable across all assets, the Divine included.</param>
/// <param name="SellPhase">For buys and holds: the phase it usually peaks in (within the horizon).</param>
/// <param name="Outlook">The shared yardstick to the target phase (<see cref="Analytics.Outlook"/>): the headline every page shows.</param>
public sealed record AssetDecision(Asset Asset, Decision Decision, AssetPrior? ToHorizon, double? VsBasket, int? SellPhase, double? SellMove, string Reason,
    Outlook? Outlook = null)
{
    /// <summary>The headline number: <see cref="Analytics.Outlook.Expected"/>, 0 for the Divine, null without a usable prior.</summary>
    public double? Expected => Outlook?.Expected;
}

/// <summary>
/// One verdict per asset, for currency, uniques and non-unique bases alike, always against the same yardstick: holding
/// Divines, and through the Divine's own change, purchasing power. Rules, in order:
/// <list type="number">
/// <item>The Divine (or a better store found by <see cref="StoreOfValue.Best"/>) is <see cref="Decision.Store"/>.</item>
/// <item>No trusted price: <see cref="Decision.Check"/>. Worth less than the sell bar, with no clear rise ahead: <see cref="Decision.Vendor"/>.</item>
/// <item>A clear rise (median after switching costs ≥ <see cref="HoldMove"/>, most leagues agreeing): <see cref="Decision.Buy"/>
/// when even the worst league beat Divines and it is liquid, otherwise <see cref="Decision.SellLater"/>. The same when the rise
/// peaks in an earlier phase than the horizon: sell at the peak.</item>
/// <item>A clear fall (median ≤ −<see cref="FallMove"/>, most leagues agreeing): <see cref="Decision.SellNow"/>.</item>
/// <item>Otherwise <see cref="Decision.Sell"/>: no edge over Divines.</item>
/// </list>
/// A prior needs <see cref="MinLeagues"/> past leagues. Priors only: few leagues, and 1.0 is a fresh launch.
/// </summary>
public static class Decide
{
    public const int MinLeagues = 3;
    public const double MinAgree = 0.6;
    /// <summary>A rise worth holding for, after the cost of selling later.</summary>
    public const double HoldMove = 0.15;
    /// <summary>A fall worth selling ahead of.</summary>
    public const double FallMove = 0.15;
    /// <summary>Divines traded per day for an exchange item to count as liquid.</summary>
    public const double MinVolDiv = 20;

    public static double VsBasket(double moveInDiv, double? divVsBasket) =>
        divVsBasket is { } d ? (1 + moveInDiv) * (1 + d) - 1 : double.NaN;

    /// <summary>Every verdict, best first within each verdict: by <see cref="AssetDecision.Expected"/> (the shared headline),
    /// most negative first for "sell now" (the biggest loss avoided), the Divine first among stores.</summary>
    public static IReadOnlyList<AssetDecision> Run(IEnumerable<Asset> assets, DecideInput input) =>
        assets.Select(a => One(a, input))
            .OrderBy(d => d.Decision)
            .ThenByDescending(d => d.Asset.Key == input.DivineKey)
            .ThenByDescending(d => RankKey(d))
            // Big moves share the clamped Expected: the raw median breaks the tie (the bigger fall or rise first).
            .ThenByDescending(d => d.Outlook is not { } o ? 0 : d.Decision == Decision.SellNow ? -o.Median : o.Median)
            .ThenByDescending(d => d.Asset.PriceDiv ?? 0)
            .ToList();

    /// <summary>What "best" means within a verdict. Stores rank by the worst league (safety), sells by the loss avoided,
    /// everything else by the expected move.</summary>
    public static double RankKey(AssetDecision d) => d.Outlook is not { } o ? double.NegativeInfinity : d.Decision switch
    {
        Decision.SellNow => -o.Expected,
        Decision.Store => o.WorstNet,
        _ => o.Expected,
    };

    private static bool Usable(AssetPrior? p, DecideRules r) => p is not null && p.N >= r.MinLeagues && double.IsFinite(p.Median);

    public static AssetDecision One(Asset a, DecideInput input)
    {
        var r = input.R;
        var p = a.Moves.GetValueOrDefault(input.TargetPhase);
        var prior = Usable(p, r) ? p : null;
        double? vsBasket = a.Key == input.DivineKey
            ? input.DivVsBasket
            : prior is not null ? VsBasket(prior.Median, input.DivVsBasket) : null;
        if (vsBasket is { } vb && !double.IsFinite(vb)) vsBasket = null;
        var outlook = a.Key == input.DivineKey ? Outlook.Divine(p?.N ?? 0) : prior is null ? null : Outlook.From(prior);
        AssetDecision D(Decision d, string reason, int? sellPhase = null, double? sellMove = null) =>
            new(a, d, prior, vsBasket, sellPhase, sellMove, reason, outlook);

        if (a.Fixed is { } fx && (a.Kind != AssetKind.Base || fx.Decision is not (Decision.Sell or Decision.Check)))
            return D(fx.Decision, fx.Reason);

        // The best peak within the horizon: the later phase with the highest clearly-agreed median.
        var peak = a.Moves.Where(kv => kv.Key > input.FromPhase && kv.Key <= input.TargetPhase && Usable(kv.Value, r) && kv.Value.Agree >= r.MinAgree)
            .Select(kv => (phase: kv.Key, move: (AssetPrior?)kv.Value)).DefaultIfEmpty((phase: 0, move: null)).MaxBy(x => x.move?.Median ?? double.NegativeInfinity);
        var span = $"{Lifecycle.Phases[input.FromPhase].Label} → {Lifecycle.Phases[input.TargetPhase].Label}";

        if (a.Fixed is { } f) return Base(a, f, prior, peak, input, D);

        if (a.Key == input.DivineKey && !Unit.IsDiv)
        {
            // Exalted (or Chaos) is what a new character counts in, not a place to save: say so instead of calling it the safe default.
            var loses = input.DivVsBasket is { } pb && pb <= -r.FallMove;
            var drift = input.DivVsBasket is { } db
                ? Loc.T($" {Unit.Plural} usually {(db < 0 ? "lose" : "gain")} {Math.Abs(db):P0} of purchasing power over {span}.",
                    $" {Unit.One} обычно {(db < 0 ? "теряет" : "прибавляет")} {Math.Abs(db):P0} покупательной способности за период {span}.")
                : "";
            var into = input.StoreKey is null ? "" : Loc.T($" What you want to save held value better in {input.StoreName ?? "another liquid item"}, in every past league.",
                $" То, что хотите сохранить, надёжнее держать в {input.StoreName ?? "другом ликвидном предмете"}: он был лучше в каждой прошлой лиге.");
            return D(loses ? Decision.SellNow : Decision.Store, Loc.T($"The currency you count in: keep what you will spend soon.{drift}{into}",
                $"Валюта, в которой вы считаете: держите столько, сколько скоро потратите.{drift}{into}"));
        }
        if (a.Key == input.DivineKey)
        {
            var inflation = input.DivVsBasket is { } dvb
                ? Loc.T($" {Unit.Plural} usually {(dvb < 0 ? "lose" : "gain")} {Math.Abs(dvb):P0} of purchasing power over {span}.",
                    $" {Unit.One} обычно {(dvb < 0 ? "теряет" : "прибавляет")} {Math.Abs(dvb):P0} покупательной способности за период {span}.")
                : "";
            return D(Decision.Store, input.StoreKey is null
                ? Loc.T($"Keep your wealth here between trades: nothing liquid held value better in past leagues.{inflation}",
                    $"Держите капитал здесь между сделками: в прошлых лигах ничто ликвидное не сохраняло стоимость лучше.{inflation}")
                : Loc.T($"The yardstick and the safe default: keep your wealth here between trades.{inflation} {input.StoreName ?? "One other liquid item"} held value even better in every past league; keep at most a fifth of your wealth there.",
                    $"Мерило и надёжный выбор по умолчанию: держите капитал здесь между сделками.{inflation} {input.StoreName ?? "Один другой ликвидный предмет"} сохранял стоимость ещё лучше в каждой прошлой лиге; держите в нём не больше пятой части капитала."));
        }
        if (a.Key == input.StoreKey)
        {
            return D(Decision.Store, Loc.T($"Held value better than {Unit.Plural} in every past league after costs ({span}). Keep at most a fifth of your wealth in one item.",
                    $"Сохранял стоимость лучше {Unit.One} в каждой прошлой лиге после издержек ({span}). Держите в одном предмете не больше пятой части капитала."),
                    peak.move is null ? null : peak.phase, peak.move?.Median);
        }

        if (a.Suspect is not null)
            return D(Decision.Check, Loc.T($"Price not trusted ({a.Suspect}): check the trade site by hand before selling or buying.",
                $"Цене нельзя доверять ({a.Suspect}): проверьте сайт торговли вручную, прежде чем продавать или покупать."));
        if (a.PriceDiv is not { } price || price <= 0)
            return D(Decision.Check, Loc.T("No current price: check by hand.", "Нет текущей цены: проверьте вручную.") + (prior is { } np && np.Agree >= r.MinAgree
                ? Loc.T($" Past leagues: usually {Pct(np.Median)} in {Unit.Plural} by {Lifecycle.Phases[input.TargetPhase].Label} ({np.N} leagues).",
                    $" Прошлые лиги: обычно {Pct(np.Median)} в {Unit.One} к фазе «{Lifecycle.Phases[input.TargetPhase].Label}» ({np.N} {Lg(np.N)}).")
                : ""));

        var net = prior is null ? double.NaN : (1 + prior.Median) * (1 - StoreOfValue.SwitchCost) - 1;
        var worstNet = prior is null ? double.NaN : (1 + prior.Lo) * (1 - StoreOfValue.SwitchCost) - 1;
        var rises = prior is not null && prior.Agree >= r.MinAgree && net >= r.HoldMove;
        var peakNet = peak.move is { } pm ? (1 + pm.Median) * (1 - StoreOfValue.SwitchCost) - 1 : double.NaN;
        var peaksEarlier = !rises && peak.move is not null && peak.phase < input.TargetPhase && peakNet >= r.HoldMove;
        var falls = prior is not null && prior.Agree >= r.MinAgree && prior.Median <= -r.FallMove;
        var cheap = price < input.MinSellDiv;
        var priceText = Loot.Price(price, input.Rates);

        // Currency is traded in stacks: a cheap unit only means "don't trade single ones", unless the history has a clear call.
        if (cheap && !(rises || peaksEarlier) && (a.Kind != AssetKind.Currency || !(falls || a.Anchor)))
            return D(Decision.Vendor, a.Kind == AssetKind.Currency
                ? Loc.T($"Worth {priceText} each, below your sell bar: use it for crafting or sell a stack in bulk; don't trade single ones.",
                    $"Стоит {priceText} за штуку, ниже вашего порога продажи: пустите на крафт или продайте стопку оптом; поштучно не торгуйте.")
                : Loc.T($"Worth {priceText}, below your sell bar: vendor it.", $"Стоит {priceText}, ниже вашего порога продажи: продайте торговцу."));

        if (rises || peaksEarlier)
        {
            var (sellPhase, sellMove) = rises && peak.move is not null && peak.move.Median > prior!.Median
                ? (peak.phase, peak.move.Median)
                : rises ? (input.TargetPhase, prior!.Median) : (peak.phase, peak.move!.Median);
            var at = Lifecycle.Phases[sellPhase].Label;
            var basis = Loc.T($"past leagues: {Pct(sellMove)} in {Unit.Plural} by {at}", $"прошлые лиги: {Pct(sellMove)} в {Unit.One} к фазе «{at}»") +
                        (prior is not null ? Loc.T($" ({prior.N} leagues, worst {Pct(prior.Lo)} by the horizon)", $" ({prior.N} {Lg(prior.N)}, худшая {Pct(prior.Lo)} к горизонту)") : "");
            if (rises && worstNet > 0 && a.Liquid && !a.StaleHistory && a.Anchor && !Unit.IsDiv)
                return D(Decision.Buy, Loc.T($"Turn spare {Unit.Plural} into it at ≈ {priceText}: it usually holds value better; {basis}.",
                    $"Обменивайте на него лишние {Unit.One} по ≈ {priceText}: обычно он лучше сохраняет стоимость; {basis}."), sellPhase, sellMove);
            if (rises && worstNet > 0 && a.Liquid && !a.StaleHistory)
                return D(Decision.Buy, Loc.T($"Buy with {Unit.Plural} at ≈ {priceText}, sell around {at}; {basis}.", $"Купите за {Unit.One} по ≈ {priceText}, продайте в фазе «{at}»; {basis}."), sellPhase, sellMove);
            var why = a.StaleHistory ? Loc.T(" A patch changed it, so not a buy.", " Его изменил патч, поэтому не покупка.")
                : rises && !(worstNet > 0) ? Loc.T(" Not every league agreed, so not a buy.", " Не все лиги согласны, поэтому не покупка.") : "";
            return D(Decision.SellLater, Loc.T($"Keep it, sell around {at}; {basis}.{why}", $"Оставьте, продайте в фазе «{at}»; {basis}.{why}"), sellPhase, sellMove);
        }

        if (falls)
            return D(Decision.SellNow, a.Anchor || cheap
                ? Loc.T($"Convert spare ones to {Unit.Plural} now{(cheap ? " (in bulk)" : "")}: usually {Pct(prior!.Median)} against {Unit.Plural} by {Lifecycle.Phases[input.TargetPhase].Label} ({prior.N} leagues).",
                    $"Обменяйте лишние на {Unit.One} сейчас{(cheap ? " (оптом)" : "")}: обычно {Pct(prior!.Median)} относительно {Unit.One} к фазе «{Lifecycle.Phases[input.TargetPhase].Label}» ({prior.N} {Lg(prior.N)}).")
                : Loc.T($"Sell now at ≈ {priceText}: usually {Pct(prior!.Median)} in {Unit.Plural} by {Lifecycle.Phases[input.TargetPhase].Label} ({prior.N} leagues, best {Pct(prior.Hi)}).",
                    $"Продайте сейчас по ≈ {priceText}: обычно {Pct(prior!.Median)} в {Unit.One} к фазе «{Lifecycle.Phases[input.TargetPhase].Label}» ({prior.N} {Lg(prior.N)}, лучшая {Pct(prior.Hi)})."));

        return D(Decision.Sell, prior is null
            ? Loc.T($"Worth ≈ {priceText}; no usable history. Sell when convenient and hold {Unit.Plural}.",
                $"Стоит ≈ {priceText}; пригодной истории нет. Продайте, когда удобно, и держите {Unit.One}.")
            : Loc.T($"Worth ≈ {priceText}; no clear edge over {Unit.Plural} ({Pct(prior.Median)} median, leagues split). Sell when convenient.",
                $"Стоит ≈ {priceText}; явного преимущества над {Unit.One} нет (медиана {Pct(prior.Median)}, лиги расходятся). Продайте, когда удобно."));
    }

    /// <summary>A wanted non-unique base: no price of its own, so the verdict is about timing, from how bases of its class
    /// moved in past leagues (<see cref="BaseLifecycle"/>). Never a buy: there is no price or liquidity to buy on.</summary>
    private static AssetDecision Base(Asset a, (Decision Decision, string Reason) f, AssetPrior? prior, (int phase, AssetPrior? move) peak,
        DecideInput input, Func<Decision, string, int?, double?, AssetDecision> d)
    {
        var r = input.R;
        if (prior is null) return d(f.Decision, Loc.T($"{f.Reason} No history for this class, so no reason to hold: sell when you find it.",
            $"{f.Reason} Истории по этому классу нет, держать незачем: продайте, когда найдёте."), null, null);
        var to = Lifecycle.Phases[input.TargetPhase].Label;
        var basis = Loc.T($"{BaseLifecycle.Source}: {Pct(prior.Median)} in {Unit.Plural} by {to} (worst {Pct(prior.Lo)}, best {Pct(prior.Hi)}, {prior.Agree:P0} of leagues agree)",
            $"{BaseLifecycle.Source}: {Pct(prior.Median)} в {Unit.One} к фазе «{to}» (худшая {Pct(prior.Lo)}, лучшая {Pct(prior.Hi)}, согласны {prior.Agree:P0} лиг)");
        var net = (1 + prior.Median) * (1 - StoreOfValue.SwitchCost) - 1;
        if (prior.Agree >= r.MinAgree && net >= r.HoldMove)
            return d(Decision.SellLater, Loc.T($"{f.Reason} Holding pays: keep it and sell around {to}; {basis}.",
                $"{f.Reason} Держать выгодно: оставьте и продайте в фазе «{to}»; {basis}."), input.TargetPhase, prior.Median);
        if (peak.move is { } pm && peak.phase < input.TargetPhase && (1 + pm.Median) * (1 - StoreOfValue.SwitchCost) - 1 >= r.HoldMove)
            return d(Decision.SellLater, Loc.T($"{f.Reason} Keep it and sell around {Lifecycle.Phases[peak.phase].Label}; {basis}.",
                $"{f.Reason} Оставьте и продайте в фазе «{Lifecycle.Phases[peak.phase].Label}»; {basis}."), peak.phase, pm.Median);
        if (prior.Agree >= r.MinAgree && prior.Median <= -r.FallMove)
            return d(Decision.SellNow, Loc.T($"{f.Reason} Sell it soon: bases like it lose value; {basis}.",
                $"{f.Reason} Продайте поскорее: такие базы дешевеют; {basis}."), null, null);
        return d(f.Decision, Loc.T($"{f.Reason} Not an investment: sell when you find it; {basis}.",
            $"{f.Reason} Не вложение: продайте, когда найдёте; {basis}."), null, null);
    }

    public static string Label(Decision d) => d switch
    {
        Decision.Buy => Loc.T("Buy / invest", "Купить"),
        Decision.SellNow => Loc.T("Sell now", "Продать сейчас"),
        Decision.SellLater => Loc.T("Hold, sell later", "Держать, продать позже"),
        Decision.Store => Loc.T("Store of value", "Хранить"),
        Decision.Sell => Loc.T("Sell when convenient", "Продать (когда удобно)"),
        Decision.Check => Loc.T("Check by hand", "Проверить вручную"),
        _ => Loc.T("Vendor", "Торговцу"),
    };

    private static string Lg(long n) => Loc.Plural(n, "лига", "лиги", "лиг");

    private static string Pct(double v) => v.ToString("+0%;-0%;0%", CultureInfo.InvariantCulture);
}
