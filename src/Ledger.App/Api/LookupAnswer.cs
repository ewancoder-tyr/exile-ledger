using System.Globalization;
using Ledger.Core;
using Ledger.Core.Analytics;

namespace Ledger.App.Api;

/// <summary>
/// Find's answer: the one thing to do with the item (sell now, vendor it, hold and sell at a phase, keep it as a store of
/// wealth, or check by hand), where it sells (exchange, players or an NPC, from the demand the data shows), a timeline of the
/// price past leagues project for each later phase, and for currency the better places to hold its value. It restates the
/// Decide verdict (the shared yardstick); nothing here decides differently.
/// </summary>
public sealed partial class PlayerApi
{
    /// <summary>How many better-holding currencies the convert list shows besides the pinned anchors.</summary>
    public const int ConvertTop = 5;

    private static LookupAnswerDto Answer(Ctx ctx, DecideDto d, DecideRowDto row, double? price, ItemText? parsed, LootEntryDto? loot, UniqueRowDto? unique,
        IReadOnlyList<LookupMoveDto> moves, CompareDto? compare, StoreDto? store, IReadOnlyList<DecideRowDto> rows, double? stackValue, bool isDivine, int? exId, int? chaosId, int? divId)
    {
        var ex = d.Rates();
        var decision = Enum.TryParse<Decision>(row.Decision, out var dv) ? dv : Decision.Check;
        var action = decision switch
        {
            Decision.SellNow or Decision.Sell => "sell",
            Decision.Vendor => "vendor",
            Decision.SellLater or Decision.Buy => "hold",
            Decision.Store => "keep",
            _ => "check",
        };
        // A hold needs a phase to sell in; without one it is a plain sale.
        var sellMove = action == "hold" ? moves.FirstOrDefault(m => m.Label == row.SellAt) : null;
        if (action == "hold" && row.SellAt is null) action = "sell";

        // Timeline: now, then every later phase priced by past leagues' median move.
        var now = Lifecycle.Phases[ctx.From];
        var steps = new List<LookupStepDto> { new(ctx.From, now.Label, true, price, price, price, 0, 0, action is "sell" or "vendor", false, true) };
        steps.AddRange(moves.Select(m => new LookupStepDto(m.Phase, m.Label, false, Proj(price, m.Median), Proj(price, m.Lo), Proj(price, m.Hi), m.Median, m.N,
            action == "hold" && m.Label == row.SellAt, m.Target, m.Usable)));
        // No price today (not traded this early): what it usually cost in this and later phases instead.
        var typical = price is null ? compare?.Series.FirstOrDefault(x => x.Key == row.Key) : null;
        if (typical is not null && compare is not null)
        {
            steps = compare.Phases.Select((label, i) => (label, i, p: typical.PriceDiv.ElementAtOrDefault(i), n: typical.Leagues.ElementAtOrDefault(i)))
                .Where(x => x.i >= ctx.From && x.p is not null)
                .Select(x => new LookupStepDto(x.i, x.label, x.i == ctx.From, x.p, null, null, null, x.n, false, x.i == ctx.ToOrNext, x.n >= ctx.Rules.MinLeagues))
                .ToList();
            if (steps.Count == 0) typical = null;
        }
        string? timelineNote = typical is not null
            ? Loc.T("Typical price in past leagues at each phase (median over leagues): there is no price for today to project from.",
                "Типичная цена в прошлых лигах в каждой фазе (медиана по лигам): сегодняшней цены, от которой считать прогноз, нет.")
            : moves.Count == 0 ? null
            : price is null
                ? Loc.T("No price feed for this, so the timeline shows past leagues' move only: price it on the trade site.",
                    "Цен на это нет, поэтому показано только движение в прошлых лигах: цену смотрите на сайте торговли.")
                : Loc.T($"Projected = today's price × past leagues' median move in {Unit.Plural} to that phase (worst..best league in brackets). A prior from few leagues, not a forecast.",
                    $"Прогноз = сегодняшняя цена × медианное движение в {Unit.One} в прошлых лигах до этой фазы (в скобках худшая..лучшая лига). Приор по немногим лигам, а не прогноз.");

        var headline = action switch
        {
            _ when isDivine && !Unit.IsDiv => Loc.T("Keep only what you will spend soon", "Держите столько, сколько скоро потратите"),
            "sell" when isDivine => Loc.T($"Keep it: {Unit.One} is the yardstick", $"Оставьте: {Unit.One} — мерило"),
            "sell" when decision == Decision.Sell => Loc.T("Sell it when convenient: no reason to wait", "Продайте, когда удобно: ждать незачем"),
            "sell" => Loc.T("Sell it now", "Продайте сейчас"),
            "vendor" => Loc.T("Sell it to a vendor (NPC)", "Продайте торговцу (NPC)"),
            "hold" => sellMove is { } sm && Proj(price, sm.Median) is { } at
                ? Loc.T($"Hold it, sell around {row.SellAt} (≈ {Loot.Price(at, ex)})", $"Держите, продайте около фазы «{row.SellAt}» (≈ {Loot.Price(at, ex)})")
                : Loc.T($"Hold it, sell around {row.SellAt}", $"Держите, продайте около фазы «{row.SellAt}»"),
            "keep" => Loc.T("Keep it: hold it as wealth, no need to sell", "Оставьте: храните как капитал, продавать не нужно"),
            _ => Loc.T("Check it by hand before deciding", "Проверьте вручную, прежде чем решать"),
        };
        if (isDivine) action = "keep";
        // Waystones and tablets below the traded tiers: neither a trade nor the NPC first, run them.
        if (row.Kind == "other" && parsed is not null && DropCheck.Read(parsed) is { Use: true })
        {
            action = "use";
            headline = Loc.T("Use it: run it yourself", "Используйте: пройдите сами");
        }
        // Rares and other unpriced drops: a player trade means pricing it by hand first.
        else if (row.Kind == "other" && action == "sell")
            headline = Loc.T("Sell it to players: price it on the trade site first", "Продайте игрокам: сначала оцените на сайте торговли");
        else if (row.Kind == "other" && action == "check")
            headline = Loc.T("Price-check it: it may be worth a player trade", "Проверьте цену: возможно, стоит продать игрокам");

        var (where, whereText) = Where(d, row, action, loot, unique);
        var (convert, convertNote) = row.Kind == "currency" ? Convert(row, store, rows, price, stackValue, isDivine, exId, chaosId, divId, d) : ([], null);
        return new LookupAnswerDto(action, headline, row.Reason, where, whereText, action == "hold" ? row.SellAt : null, steps, timelineNote, convert, convertNote);
    }

    private static double? Proj(double? price, double? move) => price is { } p && move is { } m ? p * (1 + m) : null;

    /// <summary>Where it sells, from the demand the data shows: exchange volume for currency, listings for uniques, the
    /// reference rules for bases. Below the sell bar or with no demand it goes to an NPC.</summary>
    private static (string Where, string Text) Where(DecideDto d, DecideRowDto row, string action, LootEntryDto? loot, UniqueRowDto? unique)
    {
        var ex = d.Rates();
        var bar = Loot.Price(d.MinSellDiv, ex);
        if (action == "vendor")
            return ("npc", row.Kind switch
            {
                "unique" when unique?.Listings is { } n => Loc.T($"NPC: worth less than your sell bar ({bar}) with {n} already listed, so players will not pay enough to bother.",
                    $"NPC: стоит меньше вашего порога продажи ({bar}), и уже выставлено {n}, так что игроки не заплатят достаточно, чтобы возиться."),
                "base" => Loc.T("NPC: no demand for this base at this item level; crafters do not buy it.",
                    "NPC: на эту базу с таким уровнем предмета спроса нет; крафтеры её не покупают."),
                "other" => Loc.T("NPC, for gold: nothing on it that players pay for. Rares and magic items can be disenchanted for shards instead.",
                    "Торговцу (NPC), за золото: игроки за такое не платят. Редкие и магические предметы можно вместо этого распылить на осколки."),
                _ => Loc.T($"NPC: worth less than your sell bar ({bar}), not worth a player trade.", $"NPC: стоит меньше вашего порога продажи ({bar}), не стоит сделки с игроком."),
            });
        if (row.Kind == "currency")
        {
            var vol = row.Vol24hDiv is { } v ? Loc.T($"{v:0} {Unit.Short} traded a day", $"оборот {v:0} {Unit.Short} в день") : Loc.T("no recent volume", "нет оборота за последнее время");
            if (row.PriceDiv is null)
                return ("exchange", Loc.T("Players, on the Currency Exchange, once someone trades it: past leagues barely traded it this early, so expect to wait.",
                    "Игрокам, на бирже валют, когда им начнут торговать: в прошлых лигах так рано им почти не торговали, так что придётся подождать."));
            if (loot?.Verdict == "low")
                return ("exchange", Loc.T($"Players, on the Currency Exchange in bulk ({vol}): little each, so sell a stack at once or keep it for crafting.",
                    $"Игрокам, на бирже валют оптом ({vol}): штука стоит мало, так что продавайте стопкой или оставьте для крафта."));
            return row.Liquid
                ? ("exchange", Loc.T($"Players, on the Currency Exchange: demand is there ({vol}).", $"Игрокам, на бирже валют: спрос есть ({vol})."))
                : ("exchange", Loc.T($"Players, on the Currency Exchange, but trading is thin ({vol}): expect to wait or take a lower price.",
                    $"Игрокам, на бирже валют, но торгуют мало ({vol}): придётся подождать или уступить в цене."));
        }
        if (row.Kind == "unique")
        {
            if (row.Suspect is not null || action == "check")
                return ("check", Loc.T($"Unclear: {(unique?.Listings is { } n ? $"only {n} listed" : "too few listings")}, so demand and price are not known. Price-check it on the trade site.",
                    $"Неясно: {(unique?.Listings is { } m ? $"выставлено всего {m}" : "слишком мало лотов")}, так что спрос и цена неизвестны. Проверьте цену на сайте торговли."));
            var listed = unique?.Listings is { } l ? Loc.T($" ({l} listed)", $" (выставлено {l})") : "";
            return ("players", Loc.T($"Players, from your Merchant tab: people trade it{listed} and it is worth more than your sell bar ({bar}).",
                $"Игрокам, через вкладку торговца: им торгуют{listed}, и он стоит больше вашего порога продажи ({bar})."));
        }
        if (action == "use")
            return ("self", Loc.T("Yourself: run it. Not worth a player trade at this tier; vendor the ones you have outgrown.",
                "Сами: пройдите его. На этом уровне сделка с игроком не стоит того; ненужные продайте торговцу."));
        if (row.Kind == "other")
            return action == "check"
                ? ("check", Loc.T("Maybe players: no price feed for rares, so search the trade site for its best modifiers. If similar ones list for under a few Exalted, vendor it.",
                    "Возможно, игрокам: цен на редкие предметы нет, так что поищите на сайте торговли по его лучшим свойствам. Если похожие стоят меньше нескольких Exalted — торговцу."))
                : ("players", Loc.T("Players, from your Merchant tab. No price feed for rares, so search the trade site for its best modifiers to set the price.",
                    "Игрокам, через вкладку торговца. Цен на редкие предметы нет, так что задайте цену по поиску его лучших свойств на сайте торговли."));
        return action == "check"
            ? ("check", Loc.T("Unclear: no price feed for bases or rares. Price-check it on the trade site; vendor it if nobody lists one.",
                "Неясно: цен на базы и редкие предметы нет. Проверьте цену на сайте торговли; если никто не выставляет — продайте торговцу."))
            : ("players", Loc.T("Players: crafters buy this base at this item level. No price feed, so price it on the trade site before listing.",
                "Игрокам: крафтеры покупают эту базу с таким уровнем предмета. Цен нет, так что перед выставлением проверьте цену на сайте торговли."));
    }

    /// <summary>Currencies that held value better than this one over the span (Where to hold's comparison, on the shared
    /// yardstick), best first, with Divine, Exalted and Chaos always shown and marked when they are worse than keeping it.</summary>
    private static (IReadOnlyList<LookupConvertDto>, string?) Convert(DecideRowDto row, StoreDto? store, IReadOnlyList<DecideRowDto> rows, double? price,
        double? stackValue, bool isDivine, int? exId, int? chaosId, int? divId, DecideDto d)
    {
        if (store is null || store.Rows.Count == 0) return ([], null);
        if (price is null)
            return ([], Loc.T("No price at this league age, so there is nothing to compare it with yet.", "В этом возрасте лиги цены нет, так что сравнивать пока не с чем."));
        var own = isDivine ? 0 : store.Rows.FirstOrDefault(r => r.ItemId == row.ItemId)?.Expected ?? row.Expected ?? 0;
        var anchors = store.Rows.Where(r => r.Anchor).Select(r => (int?)r.ItemId).ToArray();
        var value = stackValue ?? price;
        LookupConvertDto To(StoreRowDto r)
        {
            var dr = rows.FirstOrDefault(x => x.ItemId == r.ItemId && x.Kind == "currency");
            var p = dr?.PriceDiv ?? (r.ItemId == divId ? 1 : null);
            return new($"c:{r.ItemId}", r.ItemId, r.Name, dr?.Icon, p, r.Expected, r.WorstNet, r.N, r.Confidence, anchors.Contains(r.ItemId), r.Expected > own,
                r.Best, value is { } v && p is > 0 ? v / p : null);
        }
        var others = store.Rows.Where(r => r.ItemId != row.ItemId && r.Expected is not null).ToList();
        // Safest first: what never lost against Divines after costs, ranked by its worst league (Where to hold's own measure).
        var better = others.Where(r => r.Expected > own && r.Liquid && r.WorstNet >= 0).OrderByDescending(r => r.WorstNet).Take(ConvertTop).ToList();
        var pinned = others.Where(r => anchors.Contains(r.ItemId) && !better.Contains(r)).OrderByDescending(r => r.Expected);
        var list = better.Concat(pinned).Select(To).ToList();
        var span = $"{store.From} → {store.To}";
        string note = better.Count == 0
            ? Loc.T($"Nothing liquid held value better than {row.Name} over {span}: if you sell it, it is only to spend the proceeds. Divine, Exalted and Chaos are shown for scale.",
                $"Ничто ликвидное не сохраняло стоимость лучше, чем {row.Name}, за период {span}: продавать стоит, только чтобы потратить. Divine, Exalted и Chaos показаны для сравнения.")
            : Loc.T($"If you sell it, convert into what held value most safely over {span}: it never lost against {Unit.Plural} after costs, safest (best worst league) first; the same numbers as Where to hold. Divine, Exalted and Chaos are always shown; greyed ones held value worse than {row.Name}. Spread it: at most a fifth of your wealth per item.",
                $"Если продаёте, меняйте на то, что надёжнее всего сохраняло стоимость за период {span}: ни разу не проиграло {Unit.One} после издержек, самое надёжное (лучшая худшая лига) первым; те же числа, что в «Где хранить». Divine, Exalted и Chaos показаны всегда; серые сохраняли стоимость хуже, чем {row.Name}. Распределяйте: не больше пятой части капитала в один предмет.");
        return (list, note);
    }
}
