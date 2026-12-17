using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Dapper;
using Ledger.App.Api;
using Ledger.App.Owner;
using Ledger.Core;
using Ledger.Data;

namespace Ledger.App.Telegram;

/// <summary>
/// The Telegram bot: each user's session brief, holdings, character level, loot list and price checks. Long-polls the
/// official Bot API. Advice only: it never trades.
/// </summary>
/// <remarks>
/// A link binds one Telegram account in one chat to one site user (telegram_link). A signed-in user asks the site for
/// a one-time code and sends <c>/link CODE</c> in a private chat or a group. In a group shared by friends, each person
/// links themselves: every command acts on the account of whoever sent it, and each user's alerts go to every chat
/// they linked. Senders who are not linked in that chat get only instructions, and only for the bot's own commands.
/// </remarks>
public sealed class TelegramBot(
    IHttpClientFactory factory, PlayerApi player, PlayerRepository players, Db db, IConfiguration config, TimeProvider time,
    TelegramLinks links, PushService push, ILogger<TelegramBot> log) : BackgroundService
{
    public const string HttpClientName = "telegram";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public static string? Token(IConfiguration config) => config["LEDGER_TELEGRAM_TOKEN"] is { Length: > 0 } t ? t : null;

    private string SiteUrl => config["Ledger:PublicUrl"] is { Length: > 0 } u ? u.TrimEnd('/') : "the site";

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        if (Token(config) is null) return;
        var http = factory.CreateClient(HttpClientName);
        long offset = 0;
        var nextNotice = DateTimeOffset.MinValue;
        while (!ct.IsCancellationRequested)
        {
            try
            {
                if (links.BotUsername is null)
                {
                    var me = await http.GetFromJsonAsync<Response<BotUser>>("getMe", Json, ct);
                    links.BotUsername = me?.Result?.Username;
                    log.LogInformation("source={Source}: bot @{Bot} started", "telegram", links.BotUsername);
                }
                if (time.GetUtcNow() >= nextNotice)
                {
                    nextNotice = time.GetUtcNow().AddMinutes(10);
                    await LaunchNoticesAsync(http, ct);
                }
                var updates = await http.GetFromJsonAsync<Response<List<Update>>>($"getUpdates?timeout=50&offset={offset}&allowed_updates=%5B%22message%22%5D", Json, ct);
                foreach (var u in updates?.Result ?? [])
                {
                    offset = u.UpdateId + 1;
                    if (u.Message is { Text: not null } m) await HandleAsync(http, m, ct);
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
            {
                // Never log the request URI: it carries the token.
                log.LogWarning("source={Source}: poll failed: {Error}", "telegram", ex.GetType().Name + ": " + ex.Message.Replace(Token(config)!, "***"));
                await Task.Delay(TimeSpan.FromSeconds(15), time, ct);
            }
        }
    }

    /// <returns>The site user this Telegram account is linked to in this chat, and that user's language and currency; null if not linked.</returns>
    private async Task<(int User, string Lang, string Unit)?> UserOfAsync(long chat, long tgUser, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        var rows = (await c.QueryAsync<(int, string, string)>(new CommandDefinition(
            "SELECT t.user_id, u.lang, u.unit FROM telegram_link t JOIN app_user u ON u.id = t.user_id WHERE t.chat_id = @chat AND t.tg_user_id = @tgUser",
            new { chat, tgUser }, cancellationToken: ct))).ToList();
        return rows.Count == 0 ? null : rows[0];
    }

    private async Task<(string Lang, string Unit)> PrefsOfAsync(int user, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<(string, string)>(new CommandDefinition("SELECT lang, unit FROM app_user WHERE id = @user", new { user }, cancellationToken: ct)))
            .DefaultIfEmpty((Loc.En, Unit.Div)).First();
    }

    /// <summary>Binds this Telegram account in this chat to the user; replaces whatever either side had in this chat.</summary>
    private async Task LinkAsync(long chat, TgUser from, int user, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await c.ExecuteAsync("DELETE FROM telegram_link WHERE chat_id = @chat AND (tg_user_id = @tgUser OR user_id = @user)",
            new { chat, tgUser = from.Id, user }, tx);
        await c.ExecuteAsync("INSERT INTO telegram_link (chat_id, tg_user_id, user_id, tg_name) VALUES (@chat, @tgUser, @user, @name)",
            new { chat, tgUser = from.Id, user, name = from.Display }, tx);
        await tx.CommitAsync(ct);
    }

    private static readonly HashSet<string> Commands =
        ["/start", "/help", "/link", "/activate", "/unlink", "/brief", "/today", "/hold", "/holdings", "/level", "/loot", "/pc", "/price", "/lang", "/unit"];

    /// <summary>
    /// Answers in the sender's language: the one stored on their site account when they are linked in this chat,
    /// otherwise their Telegram app's language.
    /// </summary>
    private async Task HandleAsync(HttpClient http, Message m, CancellationToken ct)
    {
        var linked = m.From is { IsBot: false } f ? await UserOfAsync(m.Chat.Id, f.Id, ct) : null;
        using (Loc.Use(linked?.Lang ?? m.From?.LanguageCode))
        using (Unit.Use(linked?.Unit))
            await HandleCoreAsync(http, m, linked?.User, ct);
    }

    private async Task HandleCoreAsync(HttpClient http, Message m, int? user, CancellationToken ct)
    {
        var text = m.Text!.Trim();
        var chat = m.Chat.Id;
        var group = m.Chat.Type is not "private";
        var (cmd, arg, target) = Split(text);
        if (target is not null && !target.Equals(links.BotUsername, StringComparison.OrdinalIgnoreCase)) return; // another bot's command
        // A group reply quotes the message it answers, so everyone sees whose command it was.
        var replyTo = group ? m.MessageId : (long?)null;
        // Channel posts and anonymous group admins carry no person (or the GroupAnonymousBot): nobody to act for.
        if (m.From is not { IsBot: false } from)
        {
            if (Commands.Contains(cmd))
                await SendAsync(http, chat, Loc.T("I can't tell who sent that. Send it as yourself, not anonymously or as the channel.",
                    "Не могу понять, кто это отправил. Отправьте от своего имени, а не анонимно или от имени канала."), ct, replyTo);
            return;
        }
        if (cmd is "/link" or "/activate")
        {
            if (links.Redeem(arg) is not { } newUser)
            {
                await SendAsync(http, chat, Loc.T("That code is unknown or expired. Get a new one in Settings on the site.",
                    "Этот код неизвестен или истёк. Получите новый в настройках на сайте."), ct, replyTo);
                return;
            }
            await LinkAsync(chat, from, newUser, ct);
            using var linkedLang = Loc.Use((await PrefsOfAsync(newUser, ct)).Lang); // the reply in the account's language
            log.LogInformation("source={Source}: user {User} linked a {Kind} chat", "telegram", newUser, group ? "group" : "private");
            var who = group
                ? Loc.T($"Linked {BotText.H(from.Display)}: your commands in this chat now use your account, and your alerts come here too. Others in the group link themselves the same way.\n\n",
                    $"{BotText.H(from.Display)} привязан(а): ваши команды в этом чате теперь работают с вашим аккаунтом, и уведомления тоже приходят сюда. Остальные в группе привязываются так же.\n\n")
                : Loc.T("Linked: this chat now works for your account.\n\n", "Привязано: этот чат теперь работает с вашим аккаунтом.\n\n");
            await SendAsync(http, chat, who + BotText.Help, ct, replyTo);
            return;
        }
        if (user is null)
        {
            // Only the bot's own commands get an answer, so other chatter and other bots' commands stay quiet.
            if (Commands.Contains(cmd))
                await SendAsync(http, chat, Loc.T($"{(group ? BotText.H(from.Display) + ", you're" : "You're")} not linked in this chat. Sign in on {BotText.H(SiteUrl)}, open Settings → Telegram, and send the /link command it shows here.",
                    $"{(group ? BotText.H(from.Display) + ", вы" : "Вы")} не привязаны в этом чате. Войдите на {BotText.H(SiteUrl)}, откройте «Настройки» → Telegram и отправьте сюда показанную там команду /link."), ct, replyTo);
            return;
        }
        string reply;
        try { reply = await ReplyAsync(user.Value, chat, from.Id, text, ct); }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            log.LogWarning(ex, "source={Source}: command failed", "telegram");
            reply = Loc.T("Something went wrong on the server; the log has details.", "Что-то пошло не так на сервере; подробности в логе.");
        }
        await SendAsync(http, chat, reply, ct, replyTo);
    }

    /// <summary>The reply to one message from a linked sender (HTML). <paramref name="user"/> is the sender's own account.</summary>
    public async Task<string> ReplyAsync(int user, long chat, long tgUser, string text, CancellationToken ct)
    {
        if (text.StartsWith("Item Class:", StringComparison.OrdinalIgnoreCase) || text.Contains("\n--------\n"))
            return BotText.PriceCheck(await player.PriceCheckAsync(user, text, ct));
        var (cmd, arg, _) = Split(text);
        switch (cmd)
        {
            case "/brief" or "/today":
                return BotText.Brief(await player.TodayAsync(user, ct));
            case "/hold" or "/holdings":
                return await HoldAsync(user, arg, ct);
            case "/level":
                return await LevelAsync(user, arg, ct);
            case "/loot":
                return BotText.Loot(await player.LootAsync(user, null, ct));
            case "/pc" or "/price":
                return arg.Length == 0
                    ? Loc.T("Send /pc with an item name or the text copied with Ctrl+C in game.", "Отправьте /pc с названием предмета или текстом, скопированным в игре через Ctrl+C.")
                    : BotText.PriceCheck(await player.PriceCheckAsync(user, arg, ct));
            case "/lang":
                return await LangAsync(user, arg, ct);
            case "/unit":
                return await UnitAsync(user, arg, ct);
            case "/unlink":
                await using (var c = await db.OpenAsync(ct))
                    await c.ExecuteAsync(new CommandDefinition("DELETE FROM telegram_link WHERE chat_id = @chat AND tg_user_id = @tgUser",
                        new { chat, tgUser }, cancellationToken: ct));
                return Loc.T("Unlinked. Your commands here no longer reach your account, and your alerts stop coming to this chat.",
                    "Отвязано. Ваши команды здесь больше не доходят до аккаунта, и уведомления в этот чат приходить перестанут.");
            default:
                return BotText.Help;
        }
    }

    private async Task<string> HoldAsync(int user, string arg, CancellationToken ct)
    {
        if (arg.Length == 0) return BotText.Holdings(await player.HoldingsAsync(user, ct));
        if (arg.Equals("clear", StringComparison.OrdinalIgnoreCase))
        {
            await player.SaveHoldingsAsync(user, new([], Replace: true), ct);
            return Loc.T("Holdings cleared.", "Запасы очищены.");
        }
        var replace = false;
        if (arg.StartsWith("set ", StringComparison.OrdinalIgnoreCase)) { replace = true; arg = arg[4..]; }
        var parsed = await player.ParseAsync(arg, ct);
        if (parsed.Items.Count == 0)
            return Loc.T($"Nothing recognised{(parsed.Unknown.Count > 0 ? ": " + BotText.H(string.Join(", ", parsed.Unknown)) : "")}. Example: /hold divine 12, exalted 340",
                $"Ничего не распознано{(parsed.Unknown.Count > 0 ? ": " + BotText.H(string.Join(", ", parsed.Unknown)) : "")}. Пример: /hold divine 12, exalted 340");
        if (await player.SaveHoldingsAsync(user, new(parsed.Items.Select(i => new HoldingInputDto(i.ItemId, i.Qty)).ToList(), replace), ct) is { } error)
            return BotText.H(error);
        var saved = string.Join(", ", parsed.Items.Select(i => $"{BotText.H(i.Name)} {BotText.Num(i.Qty)}"));
        var unknown = parsed.Unknown.Count > 0 ? Loc.T($"\nNot recognised: {BotText.H(string.Join(", ", parsed.Unknown))}", $"\nНе распознано: {BotText.H(string.Join(", ", parsed.Unknown))}") : "";
        var h = await player.HoldingsAsync(user, ct);
        return Loc.T($"{(replace ? "Holdings replaced" : "Updated")}: {saved}.{unknown}\nWealth now ≈ {BotText.Num(h.WealthDiv)} {Unit.Short}.",
            $"{(replace ? "Запасы заменены" : "Обновлено")}: {saved}.{unknown}\nКапитал теперь ≈ {BotText.Num(h.WealthDiv)} {Unit.Short}.");
    }

    /// <summary>/lang ru or /lang en: the account's language here, on push notifications and (until the browser picks
    /// another) on the site.</summary>
    private async Task<string> LangAsync(int user, string arg, CancellationToken ct)
    {
        if (Loc.Parse(arg) is not { } lang) return Loc.T("Language: English. Switch with /lang ru (Русский) or /lang en.", "Язык: русский. Переключить: /lang en (English) или /lang ru.");
        await using (var c = await db.OpenAsync(ct))
            await c.ExecuteAsync(new CommandDefinition("UPDATE app_user SET lang = @lang WHERE id = @user", new { user, lang }, cancellationToken: ct));
        using var _ = Loc.Use(lang); // the confirmation already in the new language
        return Loc.T("Language set to English.", "Язык переключён на русский.");
    }

    /// <summary>/unit ex or /unit div: the currency this account's answers are counted and judged in, here and (until the
    /// browser picks another) on the site.</summary>
    private async Task<string> UnitAsync(int user, string arg, CancellationToken ct)
    {
        if (Unit.Parse(arg) is not { } unit)
            return Loc.T($"Counting in {Unit.Plural}. Switch with /unit ex, /unit div or /unit chaos.", $"Всё считается в {Unit.One}. Переключить: /unit ex, /unit div или /unit chaos.");
        await using (var c = await db.OpenAsync(ct))
            await c.ExecuteAsync(new CommandDefinition("UPDATE app_user SET unit = @unit WHERE id = @user", new { user, unit }, cancellationToken: ct));
        using var _ = Unit.Use(unit);
        return Loc.T($"Prices and advice now count in {Unit.Plural}.", $"Цены и советы теперь считаются в {Unit.One}.");
    }

    private async Task<string> LevelAsync(int user, string arg, CancellationToken ct)
    {
        var profile = (await players.ProfileAsync(user, ct)).Profile ?? player.DefaultProfile;
        if (arg.Length == 0)
            return Loc.T($"Character level: {(profile.CharacterLevel?.ToString() ?? "not set")}. Set it with /level 23.",
                $"Уровень персонажа: {(profile.CharacterLevel?.ToString() ?? "не задан")}. Задайте его командой /level 23.");
        if (!int.TryParse(arg, out var level) || level is < 1 or > 100) return Loc.T("Level must be 1–100, e.g. /level 23.", "Уровень должен быть 1–100, например /level 23.");
        await players.SaveProfileAsync(user, profile with { CharacterLevel = level }, ct);
        return Loc.T($"Character level set to {level}. Loot lists and the filter's auto strictness follow it.",
            $"Уровень персонажа: {level}. Списки добычи и автоматическая строгость фильтра настроятся по нему.");
    }

    /// <summary>Once a user's planned league is live, sends them the first brief (outside quiet hours), once.</summary>
    private async Task LaunchNoticesAsync(HttpClient http, CancellationToken ct)
    {
        if (BotText.QuietHours(time.GetUtcNow())) return;
        List<(int User, long? Chat, string? Name)> rows;
        await using (var c = await db.OpenAsync(ct))
            rows = (await c.QueryAsync<(int, long?, string?)>(new CommandDefinition("""
                SELECT u.id, t.chat_id, t.tg_name FROM app_user u LEFT JOIN telegram_link t ON t.user_id = u.id
                WHERE t.chat_id IS NOT NULL OR EXISTS (SELECT 1 FROM push_subscription p WHERE p.user_id = u.id)
                """, cancellationToken: ct))).ToList();
        foreach (var userRows in rows.GroupBy(r => r.User))
        {
            var user = userRows.Key;
            var prefs = await PrefsOfAsync(user, ct);
            using var langScope = Loc.Use(prefs.Lang);
            using var unitScope = Unit.Use(prefs.Unit);
            var ctx = await player.ContextAsync(user, ct);
            if (ctx.Dto.Pending || ctx.Profile.PlannedStartUtc is not { } planned) continue;
            var key = $"launch:{user}:{planned:yyyy-MM-dd}";
            await using var c = await db.OpenAsync(ct);
            if (await c.ExecuteScalarAsync<int>(new CommandDefinition("SELECT count(*) FROM bot_state WHERE key = @key", new { key }, cancellationToken: ct)) > 0) continue;
            var chats = userRows.Where(r => r.Chat is not null).ToList();
            if (chats.Count > 0)
            {
                var body = Loc.T($"<b>{BotText.H(ctx.Dto.LeagueName)} is live.</b> Advice now uses its own prices.\n\n",
                    $"<b>{BotText.H(ctx.Dto.LeagueName)} началась.</b> Советы теперь используют её собственные цены.\n\n") + BotText.Brief(await player.TodayAsync(user, ct));
                // Group chats (negative ids) carry several people's alerts: name whose this one is.
                foreach (var (_, chat, name) in chats)
                    await SendAsync(http, chat!.Value, chat < 0
                        ? Loc.T($"<b>For {BotText.H(name ?? "a linked member")}</b>\n", $"<b>Для {BotText.H(name ?? "привязанного участника")}</b>\n") + body
                        : body, ct);
            }
            try { await push.SendAsync(user, Loc.T($"{ctx.Dto.LeagueName} is live", $"{ctx.Dto.LeagueName} началась"), Loc.T("Your first brief is ready.", "Ваша первая сводка готова."), "/", ct); }
            catch (Exception ex) when (ex is not OperationCanceledException) { log.LogWarning("source={Source}: launch push failed: {Error}", "push", ex.Message); }
            await c.ExecuteAsync(new CommandDefinition("INSERT INTO bot_state (key, value) VALUES (@key, 'sent') ON CONFLICT DO NOTHING", new { key }, cancellationToken: ct));
        }
    }

    private async Task SendAsync(HttpClient http, long chat, string html, CancellationToken ct, long? replyTo = null)
    {
        foreach (var part in BotText.Chunks(html))
        {
            var reply = replyTo is { } id ? new ReplyParameters(id, AllowSendingWithoutReply: true) : null;
            replyTo = null; // only the first part quotes the command
            using var r = await http.PostAsJsonAsync("sendMessage",
                new SendMessage(chat, part, "HTML", new LinkPreview(true), reply), Json, ct);
            if (!r.IsSuccessStatusCode)
                log.LogWarning("source={Source}: sendMessage {Status}: {Body}", "telegram", (int)r.StatusCode, await r.Content.ReadAsStringAsync(ct));
        }
    }

    /// <returns>The lower-cased command, its argument, and the bot it was addressed to ("/brief@my_bot" in groups), if any.</returns>
    public static (string cmd, string arg, string? target) Split(string text)
    {
        text = text.Trim();
        var sp = text.IndexOfAny([' ', '\n']);
        var cmd = (sp < 0 ? text : text[..sp]).ToLowerInvariant();
        string? target = null;
        var at = cmd.IndexOf('@');
        if (at > 0) { target = cmd[(at + 1)..]; cmd = cmd[..at]; }
        return (cmd, sp < 0 ? "" : text[(sp + 1)..].Trim(), target);
    }

    private sealed record Response<T>(bool Ok, T? Result);
    private sealed record BotUser(long Id, string? Username);
    private sealed record Update(long UpdateId, Message? Message);
    private sealed record Message(long MessageId, Chat Chat, TgUser? From, string? Text);
    private sealed record Chat(long Id, string? Type);
    private sealed record TgUser(long Id, bool IsBot, string? FirstName, string? LastName, string? Username, string? LanguageCode)
    {
        public string Display => Username is { Length: > 0 } u ? "@" + u : $"{FirstName} {LastName}".Trim() is { Length: > 0 } n ? n : $"user {Id}";
    }
    private sealed record SendMessage(long ChatId, string Text, string ParseMode, LinkPreview LinkPreviewOptions, ReplyParameters? ReplyParameters);
    private sealed record LinkPreview(bool IsDisabled);
    private sealed record ReplyParameters(long MessageId, bool AllowSendingWithoutReply);
}
