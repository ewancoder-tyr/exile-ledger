using Dapper;
using Ledger.Core;
using Ledger.Data;

namespace Ledger.App.Api;

/// <summary>
/// Every background data source with its newest data point, last runs and holes: the dashboard's answer to "is
/// everything up to date?". Reads small aggregates only.
/// </summary>
public sealed class DataHealthApi(Db db, SyncStateRepository sync, Ingest.Cx.CxOptions cx, TimeProvider time)
{
    /// <summary>A source, with its label and cadence in both languages (picked per request).</summary>
    private sealed record Spec(string Key, (string En, string Ru) Label, string SyncKey, TimeSpan MaxAge, (string En, string Ru) Every);

    // Max age = refresh cadence + the source's own delay + slack.
    private static readonly Spec[] Specs =
    [
        new("cx", ("Currency Exchange history (official, hourly)", "История биржи валют (официальная, по часам)"), "cx", TimeSpan.FromHours(3),
            ("every hour; on start, every missing hour since the last one", "каждый час; при запуске — все пропущенные часы с последнего")),
        new("derive", ("Prices, candles and lifecycles (derived)", "Цены, свечи и фазы (расчётные)"), "derive", TimeSpan.FromHours(3),
            ("after new exchange hours", "после новых часов биржи")),
        new("ninja-exchange", ("poe.ninja exchange overview", "poe.ninja: обзор биржи"), "ninja", TimeSpan.FromHours(3), ("every hour", "каждый час")),
        new("ninja-items", ("poe.ninja unique prices", "poe.ninja: цены уникальных"), "ninja", TimeSpan.FromHours(3),
            ("every hour (poe.ninja recalculates about daily)", "каждый час (poe.ninja пересчитывает примерно раз в день)")),
        new("poe2scout", ("poe2scout unique prices by day", "poe2scout: цены уникальных по дням"), "poe2scout", TimeSpan.FromDays(3),
            ("daily; on start, every missing day", "раз в день; при запуске — все пропущенные дни")),
        new("gamedata", ("Game data (item names and classes)", "Данные игры (названия и классы предметов)"), "gamedata", TimeSpan.FromDays(3), ("daily", "раз в день")),
        new("filters", ("Loot filter base lists (NeverSink)", "Базовые фильтры добычи (NeverSink)"), "filters", TimeSpan.FromDays(3), ("daily", "раз в день")),
        new("backtest", ("Track record (backtest)", "Точность (бэктест)"), "backtest", TimeSpan.FromDays(2), ("daily", "раз в день")),
        new("advice", ("Live advice log", "Журнал текущих советов"), "advice", TimeSpan.FromHours(3), ("every hour", "каждый час")),
    ];

    private static long? U(DateTime? d) => d is { } v ? new DateTimeOffset(DateTime.SpecifyKind(v, DateTimeKind.Utc)).ToUnixTimeSeconds() : null;
    private static DateTimeOffset? O(DateTime? d) => d is { } v ? new DateTimeOffset(DateTime.SpecifyKind(v, DateTimeKind.Utc)) : null;

    public async Task<DataHealthDto> HealthAsync(CancellationToken ct)
    {
        var now = time.GetUtcNow();
        var states = (await sync.AllAsync(ct)).ToDictionary(s => s.Source);
        await using var c = await db.OpenAsync(ct);
        var n = await c.QuerySingleAsync<(DateTime? cx, long cxBad, DateTime? derive, DateTime? ninjaEx, DateTime? ninjaItems, DateTime? scout,
            DateTime? game, DateTime? backtest, DateTime? advice, DateTime? itemsFirst, long itemHours)>(new CommandDefinition("""
            SELECT (SELECT max(hour) + interval '1 hour' FROM raw_hour WHERE realm = @realm AND status = 'ok'),
                   (SELECT count(*) FROM raw_hour WHERE realm = @realm AND status <> 'ok'),
                   (SELECT max(hour) + interval '1 hour' FROM price_hour),
                   (SELECT max(ts) FROM ninja_snapshot),
                   (SELECT max(ts) FROM ninja_item_snapshot),
                   (SELECT max(day) FROM scout_unique_day),
                   (SELECT max(loaded_at) FROM game_base),
                   (SELECT max(computed_at) FROM backtest_summary),
                   (SELECT max(hour) + interval '1 hour' FROM advice_log),
                   (SELECT min(ts) FROM ninja_item_snapshot WHERE ts > now() - interval '7 days'),
                   (SELECT count(DISTINCT date_trunc('hour', ts)) FROM ninja_item_snapshot WHERE ts > now() - interval '7 days')
            """, new { realm = cx.Realm }, cancellationToken: ct, commandTimeout: 60));
        var newest = new Dictionary<string, DateTime?>
        {
            ["cx"] = n.cx, ["derive"] = n.derive, ["ninja-exchange"] = n.ninjaEx, ["ninja-items"] = n.ninjaItems, ["poe2scout"] = n.scout,
            ["gamedata"] = n.game, ["filters"] = states.GetValueOrDefault("filters")?.LastSuccess, ["backtest"] = n.backtest, ["advice"] = n.advice,
        };
        // Hours without a poe.ninja snapshot in the last week (poe.ninja keeps no history, so they cannot be fetched later).
        var ninjaGap = n.itemsFirst is { } first
            ? Math.Max(0, (int)Math.Floor((now.UtcDateTime - first).TotalHours) - (int)n.itemHours)
            : 0;
        var gaps = new Dictionary<string, string?>
        {
            ["cx"] = n.cxBad > 0 ? Loc.T($"{n.cxBad} hour(s) not published by GGG yet; retried every run",
                $"{n.cxBad} {Loc.Plural(n.cxBad, "час", "часа", "часов")} GGG ещё не опубликовала; повтор при каждом запуске") : null,
            ["ninja-items"] = ninjaGap > 1 ? Loc.T($"{ninjaGap} hour(s) without a snapshot in the last week (poe.ninja keeps no history; poe2scout fills those days)",
                $"{ninjaGap} {Loc.Plural(ninjaGap, "час", "часа", "часов")} без снимка за последнюю неделю (poe.ninja не хранит историю; эти дни восполняет poe2scout)") : null,
            ["ninja-exchange"] = ninjaGap > 1 ? Loc.T("same hours as the unique prices; the official exchange history above has every hour",
                "те же часы, что у цен уникальных; в официальной истории биржи выше есть каждый час") : null,
        };
        var rows = Specs.Select(s =>
        {
            var st = states.GetValueOrDefault(s.SyncKey);
            var state = DataHealth.Of(now, O(newest[s.Key]), s.MaxAge, O(st?.LastSuccess), O(st?.LastErrorAt));
            return new DataSourceDto(s.Key, Loc.T(s.Label.En, s.Label.Ru), state.ToString().ToLowerInvariant(), U(newest[s.Key]), U(st?.LastSuccess), U(st?.LastErrorAt),
                st?.LastErrorAt > st?.LastSuccess || (st?.LastErrorAt is not null && st.LastSuccess is null) ? st!.LastError : null,
                Loc.T(s.Every.En, s.Every.Ru), st?.Detail, gaps.GetValueOrDefault(s.Key));
        }).ToList();
        return new DataHealthDto(now.ToUnixTimeSeconds(), rows.All(r => r.State == "ok"), rows);
    }
}
