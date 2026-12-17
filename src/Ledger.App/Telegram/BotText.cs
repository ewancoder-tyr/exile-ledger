using System.Globalization;
using System.Net;
using System.Text;
using Ledger.App.Api;
using Ledger.Core;

namespace Ledger.App.Telegram;

/// <summary>Telegram message texts (HTML parse mode) built from the same DTOs the dashboard shows.</summary>
public static class BotText
{
    private static readonly TimeZoneInfo Tbilisi = TimeZoneInfo.FindSystemTimeZoneById("Asia/Tbilisi");
    public const int MaxLength = 4000; // Telegram's limit is 4096

    public static string Help => Loc.T("""
        <b>exile-ledger</b>: advice only, you place every trade. Commands act on the account of whoever sends them.
        /brief: what to do this session
        /hold: your holdings · /hold divine 12, exalted 340 (adds or updates) · /hold set … (replaces all) · /hold clear
        /level 23: set your character level (loot lists and filter strictness follow it)
        /loot: drops worth selling to players at your level
        /unlink: stop using this chat (for you only)
        /pc Mageblood: price check (or paste item text copied with Ctrl+C in game)
        /lang ru|en: language of replies, alerts and the site (Русский / English)
        /unit ex|div|chaos: count prices and advice in Exalts, Divines or Chaos Orbs
        In a group, each person links themselves with their own code from the site, and your /brief and /hold are visible to the group.
        Add @botname to commands there (/brief@botname); pasted item text needs /pc in front.
        """, """
        <b>exile-ledger</b>: только советы, каждую сделку совершаете вы. Команды работают с аккаунтом того, кто их отправил.
        /brief: что делать в эту сессию
        /hold: ваши запасы · /hold divine 12, exalted 340 (добавить или обновить) · /hold set … (заменить всё) · /hold clear
        /level 23: задать уровень персонажа (по нему строятся списки добычи и строгость фильтра)
        /loot: дроп, который стоит продавать игрокам на вашем уровне
        /unlink: перестать пользоваться этим чатом (только для вас)
        /pc Mageblood: проверка цены (или вставьте текст предмета, скопированный в игре через Ctrl+C)
        /lang ru|en: язык ответов, уведомлений и сайта (Русский / English)
        /unit ex|div|chaos: считать цены и советы в Exalted, Divine или Chaos
        В группе каждый привязывает себя своим кодом с сайта, и ваши /brief и /hold видны всей группе.
        Там добавляйте @botname к командам (/brief@botname); перед вставленным текстом предмета нужен /pc.
        """);

    public static string H(string s) => WebUtility.HtmlEncode(s);

    public static string Num(double v) => v.ToString(Math.Abs(v) >= 100 ? "#,0" : Math.Abs(v) >= 10 ? "0.#" : "0.##", CultureInfo.InvariantCulture);

    private static string Pct(double v) => v.ToString("+0%;-0%;0%", CultureInfo.InvariantCulture);

    /// <summary>01:00–09:00 Asia/Tbilisi: only time-critical messages.</summary>
    public static bool QuietHours(DateTimeOffset now) => TimeZoneInfo.ConvertTime(now, Tbilisi).Hour is >= 1 and < 9;

    public static string Brief(TodayDto t)
    {
        var c = t.Context;
        var sb = new StringBuilder();
        var when = c.Pending && c.Start is { } s
            ? Loc.T($"starts in {Span(s - c.ServerTime)}", $"старт через {Span(s - c.ServerTime)}")
            : Loc.T($"league day {c.AgeDays.ToString("0.#", CultureInfo.InvariantCulture)}", $"день лиги {c.AgeDays.ToString("0.#", CultureInfo.InvariantCulture)}");
        sb.AppendLine($"<b>{H(c.LeagueName)}</b>: {when} · {H(c.PhaseLabel)}");
        var rate = c.ExPerDiv is { } r ? $" · 1 Div = {Num(r)} Ex" : "";
        if (c.Horizon is { } hz) sb.AppendLine(Loc.T($"Looking ahead to {H(hz)}{rate}", $"Горизонт: {H(hz)}{rate}"));
        if (c.Profile.Objective == "burn") sb.AppendLine(Loc.T("<b>Burn mode: no trading suggestions.</b>", "<b>Режим трат: торговых советов нет.</b>"));
        sb.AppendLine(t.HoldingsCount > 0
            ? Loc.T($"Wealth ≈ {Num(t.WealthDiv)} {Unit.Short} ({t.HoldingsCount} items{(t.HoldingsUpdated is { } u ? $", updated {Ago(c.ServerTime - u)}" : "")})",
                $"Капитал ≈ {Num(t.WealthDiv)} {Unit.Short} ({t.HoldingsCount} {Loc.Plural(t.HoldingsCount, "позиция", "позиции", "позиций")}{(t.HoldingsUpdated is { } ru ? $", обновлено {Ago(c.ServerTime - ru)}" : "")})")
            : Loc.T("No holdings entered: /hold divine 3, exalted 120", "Запасы не введены: /hold divine 3, exalted 120"));

        if (t.Actions.Count > 0)
        {
            sb.AppendLine().AppendLine(Loc.T("<b>Do now</b>", "<b>Сделайте сейчас</b>"));
            var i = 1;
            foreach (var a in t.Actions)
            {
                sb.AppendLine($"{i++}. {H(a.Instruction)}");
                sb.AppendLine(Loc.T($"   {Pct(a.ExpectedMove)} by {H(a.Horizon)}, ≈ +{Num(a.ExpectedGainDiv)} {Unit.Short} · skip if {H(a.SkipIf)}",
                    $"   {Pct(a.ExpectedMove)} к горизонту ({H(a.Horizon)}), ≈ +{Num(a.ExpectedGainDiv)} {Unit.Short} · {H(a.SkipIf)}"));
            }
        }
        else if (c.Profile.Objective != "burn" && !c.Pending)
        {
            sb.AppendLine().AppendLine(Loc.T("Nothing to trade right now: hold.", "Сейчас торговать нечем: держите."));
        }

        if (t.HoldVerdict is { } hv && c.Profile.Objective != "burn")
            sb.AppendLine().AppendLine(Loc.T("<b>Where to hold</b>", "<b>Где хранить</b>")).AppendLine(H(hv));

        if (t.Currency.Count > 0)
        {
            sb.AppendLine().AppendLine(Loc.T("<b>Currency</b>", "<b>Валюта</b>"));
            foreach (var p in t.Currency) sb.AppendLine($"• {H(p.Headline)}");
        }
        if (t.Watch.Count > 0)
        {
            sb.AppendLine().AppendLine(Loc.T("<b>Watch</b>", "<b>Список наблюдения</b>"));
            foreach (var w in t.Watch.Take(6))
                sb.AppendLine(Loc.T($"• {H(w.Side)} {H(w.Name)}: {Pct(w.ExpectedMove)} by {H(w.Horizon)}",
                    $"• {SideRu(w.Side)} {H(w.Name)}: {Pct(w.ExpectedMove)} к горизонту ({H(w.Horizon)})"));
        }
        foreach (var n in t.Notes) sb.AppendLine().Append("<i>").Append(H(n)).AppendLine("</i>");
        sb.AppendLine().Append(Loc.T($"<i>Unvalidated: based on {t.BasisLeagues.Count} past league{(t.BasisLeagues.Count == 1 ? "" : "s")}. Check prices in game first.</i>",
            $"<i>Не проверено: по {t.BasisLeagues.Count} {Loc.Plural(t.BasisLeagues.Count, "прошлой лиге", "прошлым лигам", "прошлым лигам")}. Сначала проверьте цены в игре.</i>"));
        return sb.ToString();
    }

    public static string Holdings(HoldingsDto h)
    {
        if (h.Items.Count == 0) return Loc.T("No holdings entered. Example: /hold divine 12, exalted 340", "Запасы не введены. Пример: /hold divine 12, exalted 340");
        var sb = new StringBuilder(Loc.T("<b>Holdings</b>", "<b>Запасы</b>") + $" ≈ {Num(h.WealthDiv)} {Unit.Short}{(h.WealthEx is { } ex ? $" ({Num(ex)} {Unit.OtherShort})" : "")}\n");
        foreach (var i in h.Items.Take(25))
            sb.AppendLine($"• {H(i.Name)} × {Num(i.Qty)}{(i.ValueDiv is { } v ? $" ≈ {Num(v)} {Unit.Short}" : Loc.T(" (no price)", " (нет цены)"))}");
        if (h.Items.Count > 25) sb.AppendLine(Loc.T($"… and {h.Items.Count - 25} more", $"… и ещё {h.Items.Count - 25}"));
        return sb.ToString();
    }

    public static string Loot(LootDto l)
    {
        var sb = new StringBuilder(Loc.T($"<b>Sell to players, not vendors</b> (level {(l.CharacterLevel?.ToString() ?? "any")}, from {Num(l.LootMinEx)} Ex)\n",
            $"<b>Продавайте игрокам, не торговцам</b> (уровень {(l.CharacterLevel?.ToString() ?? "любой")}, от {Num(l.LootMinEx)} Ex)\n"));
        var uniques = l.Uniques.Where(e => e.Verdict == "sell" && e.Suspect is null).Take(12).ToList();
        if (uniques.Count > 0)
        {
            sb.AppendLine().AppendLine(Loc.T("<b>Uniques</b>", "<b>Уникальные</b>"));
            foreach (var e in uniques) sb.AppendLine($"• {H(e.Name)} ({H(e.BaseType ?? "")}): {Price(e)}");
        }
        var keep = l.Currency.Where(e => e.Verdict == "keep").Take(6).ToList();
        if (keep.Count > 0)
        {
            sb.AppendLine().AppendLine(Loc.T("<b>Keep (expected to rise)</b>", "<b>Оставить (ожидается рост)</b>"));
            foreach (var e in keep) sb.AppendLine($"• {H(e.Name)}: {H(e.Note)}");
        }
        var sell = l.Currency.Where(e => e.Verdict == "sell").Take(10).ToList();
        if (sell.Count > 0)
        {
            sb.AppendLine().AppendLine(Loc.T("<b>Currency worth selling</b>", "<b>Валюта, которую стоит продать</b>"));
            foreach (var e in sell) sb.AppendLine($"• {H(e.Name)}: {Price(e)}");
        }
        return sb.ToString();
    }

    public static string PriceCheck(PriceCheckDto p) => p.Entry is { } e
        ? $"<b>{H(e.Name)}</b>{(e.BaseType is { } b && b != e.Name ? $" ({H(b)})" : "")}: {Price(e)}\n{H(p.Message)}{(e.Suspect is { } s ? Loc.T($"\n<i>Price not trusted: {H(s)}</i>", $"\n<i>Цене нельзя доверять: {H(s)}</i>") : "")}"
        : H(p.Message);

    /// <summary>Divines from 1 up and Exalted below; only Exalted when the account counts in them.</summary>
    private static string Price(LootEntryDto e) => !Unit.IsDiv ? $"{Num(e.ValueDiv)} {Unit.Short}" : e.ValueDiv >= 1 ? $"{Num(e.ValueDiv)} Div" : $"{Num(e.ValueEx)} Ex";

    private static string Span(long seconds)
    {
        if (seconds <= 0) return Loc.T("now", "сейчас");
        var d = seconds / 86400;
        var h = seconds % 86400 / 3600;
        return d > 0 ? Loc.T($"{d} d {h} h", $"{d} д {h} ч") : Loc.T($"{h} h {seconds % 3600 / 60} min", $"{h} ч {seconds % 3600 / 60} мин");
    }

    private static string Ago(long seconds) =>
        seconds < 3600 ? Loc.T("just now", "только что")
        : seconds < 86400 ? Loc.T($"{seconds / 3600} h ago", $"{seconds / 3600} ч назад") : Loc.T($"{seconds / 86400} d ago", $"{seconds / 86400} д назад");

    private static string SideRu(string side) => side switch { "buy" => "купить", "sell" => "продать", _ => H(side) };

    /// <summary>Splits a long message on line breaks so each part fits one Telegram message.</summary>
    public static IEnumerable<string> Chunks(string html)
    {
        if (html.Length <= MaxLength) { yield return html; yield break; }
        var sb = new StringBuilder();
        foreach (var line in html.Split('\n'))
        {
            if (sb.Length + line.Length + 1 > MaxLength && sb.Length > 0) { yield return sb.ToString(); sb.Clear(); }
            sb.Append(line.Length > MaxLength ? line[..MaxLength] : line).Append('\n');
        }
        if (sb.Length > 0) yield return sb.ToString();
    }
}
