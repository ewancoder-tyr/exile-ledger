using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using Dapper;
using Google.Apis.Auth;
using Ledger.Core;
using Ledger.Data;

namespace Ledger.App.Owner;

/// <summary>
/// Sign-in with Google. The page gets an ID token from Google's sign-in button and posts it once; we check Google's
/// signature and that it was issued to our client id, find or create the user by Google's account id (sub), and set
/// an HttpOnly, SameSite=Strict session cookie holding a random token. Only the token's SHA-256 is stored, so a
/// session row can be deleted to sign that browser out. We keep the account id and display name, nothing else.
/// Market data is public; personal endpoints need a session.
/// </summary>
public sealed class UserAuth(Db db, IConfiguration config, TimeProvider time, ILogger<UserAuth> log)
{
    public const string CookieName = "exile_session";
    public const int LocalUser = 1;

    public sealed record Session(int Id, int UserId, string Label, DateTime CreatedAt, DateTime LastSeenAt);
    public sealed record User(int Id, string Name, string Lang, string Unit);

    private readonly ConcurrentDictionary<string, (int User, int Session, DateTimeOffset Seen)> known = new();

    /// <summary>Local development without sign-in (Ledger:AuthDisabled=true): every visitor is the local user.</summary>
    public bool Disabled => config.GetValue("Ledger:AuthDisabled", false);

    public string? GoogleClientId => config["Ledger:GoogleClientId"] is { Length: > 0 } id ? id : null;

    public void Start()
    {
        if (Disabled) log.LogWarning("source={Source}: sign-in is disabled (Ledger:AuthDisabled): every visitor is the local user", "auth");
        else if (GoogleClientId is null) log.LogWarning("source={Source}: Ledger:GoogleClientId is not set: nobody can sign in", "auth");
    }

    /// <returns>The user, or null when Google's token does not check out.</returns>
    public async Task<User?> SignInAsync(HttpContext http, string credential, string? label, CancellationToken ct)
    {
        if (GoogleClientId is not { } clientId) return null;
        GoogleJsonWebSignature.Payload payload;
        try
        {
            payload = await GoogleJsonWebSignature.ValidateAsync(credential, new GoogleJsonWebSignature.ValidationSettings { Audience = [clientId] });
        }
        catch (InvalidJwtException ex)
        {
            log.LogInformation("source={Source}: rejected a Google token: {Reason}", "auth", ex.Message);
            return null;
        }
        if (string.IsNullOrEmpty(payload.Subject)) return null;
        var name = payload.Name ?? payload.GivenName ?? "";
        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var device = string.IsNullOrWhiteSpace(label) ? "browser" : label.Trim()[..Math.Min(label.Trim().Length, 80)];
        await using var c = await db.OpenAsync(ct);
        // A new account starts in the language and currency the site was showing when it signed in.
        var (userId, lang, unit) = await c.QuerySingleAsync<(int, string, string)>(new CommandDefinition("""
            INSERT INTO app_user (google_sub, name, lang, unit) VALUES (@sub, @name, @lang, @unit)
            ON CONFLICT (google_sub) DO UPDATE SET name = excluded.name, last_seen_at = now()
            RETURNING id, lang, unit
            """, new { sub = payload.Subject, name, lang = Ledger.Core.Loc.Current, unit = Ledger.Core.Unit.Current }, cancellationToken: ct));
        await c.ExecuteAsync(new CommandDefinition("INSERT INTO user_session (token_hash, user_id, label) VALUES (@hash, @userId, @device)",
            new { hash = Hash(token), userId, device }, cancellationToken: ct));
        http.Response.Cookies.Append(CookieName, token, new CookieOptions
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Strict,
            Secure = http.Request.IsHttps || (config["Ledger:PublicUrl"]?.StartsWith("https:", StringComparison.Ordinal) ?? false),
            Path = "/",
            MaxAge = TimeSpan.FromDays(365),
            IsEssential = true,
        });
        log.LogInformation("source={Source}: user {User} signed in ({Device})", "auth", userId, device);
        return new User(userId, name, lang, unit);
    }

    /// <summary>The signed-in user and session behind the request, or null. With sign-in disabled, the local user.</summary>
    public async Task<(int User, int? Session)?> CurrentAsync(HttpContext http, CancellationToken ct)
    {
        if (Disabled) return (LocalUser, null);
        if (!http.Request.Cookies.TryGetValue(CookieName, out var token) || token.Length is < 20 or > 100) return null;
        var hash = Hash(token);
        var key = Convert.ToHexString(hash);
        var now = time.GetUtcNow();
        if (known.TryGetValue(key, out var k) && now - k.Seen < TimeSpan.FromMinutes(5)) return (k.User, k.Session);
        await using var c = await db.OpenAsync(ct);
        var row = (await c.QueryAsync<(int Session, int User)>(new CommandDefinition(
            "UPDATE user_session SET last_seen_at = now() WHERE token_hash = @hash RETURNING id, user_id", new { hash }, cancellationToken: ct))).ToList();
        if (row.Count == 0) { known.TryRemove(key, out _); return null; }
        known[key] = (row[0].User, row[0].Session, now);
        return (row[0].User, row[0].Session);
    }

    public async Task<User?> UserAsync(int id, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.QuerySingleOrDefaultAsync<User>(new CommandDefinition("SELECT id, name, lang, unit FROM app_user WHERE id = @id", new { id }, cancellationToken: ct));
    }

    /// <summary>The user's language for Telegram and push messages ("en" or "ru").</summary>
    public async Task SetLangAsync(int user, string lang, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("UPDATE app_user SET lang = @lang WHERE id = @user", new { user, lang }, cancellationToken: ct));
    }

    /// <summary>The currency the user's Telegram and push messages count in ("div" or "ex").</summary>
    public async Task SetUnitAsync(int user, string unit, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("UPDATE app_user SET unit = @unit WHERE id = @user", new { user, unit }, cancellationToken: ct));
    }

    public async Task SignOutAsync(HttpContext http, int? session, CancellationToken ct)
    {
        if (session is { } s) await RevokeAsync(null, s, ct);
        http.Response.Cookies.Delete(CookieName, new CookieOptions { Path = "/" });
    }

    public async Task<IReadOnlyList<Session>> SessionsAsync(int user, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return (await c.QueryAsync<Session>(new CommandDefinition("""
            SELECT id, user_id AS UserId, label, created_at AS CreatedAt, last_seen_at AS LastSeenAt
            FROM user_session WHERE user_id = @user ORDER BY last_seen_at DESC
            """, new { user }, cancellationToken: ct))).ToList();
    }

    /// <param name="user">Only revoke a session of this user (null: any).</param>
    public async Task<bool> RevokeAsync(int? user, int session, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        var n = await c.ExecuteAsync(new CommandDefinition(
            "DELETE FROM user_session WHERE id = @session AND (@user IS NULL OR user_id = @user)", new { session, user }, cancellationToken: ct));
        foreach (var (key, v) in known) if (v.Session == session) known.TryRemove(key, out _);
        return n > 0;
    }

    /// <summary>Deletes the user and everything of theirs (profile, holdings, sessions, push, Telegram link).</summary>
    public async Task DeleteUserAsync(int user, CancellationToken ct)
    {
        if (user == LocalUser) return;
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("DELETE FROM app_user WHERE id = @user", new { user }, cancellationToken: ct));
        foreach (var (key, v) in known) if (v.User == user) known.TryRemove(key, out _);
        log.LogInformation("source={Source}: user {User} deleted their account", "auth", user);
    }

    private static byte[] Hash(string token) => SHA256.HashData(Encoding.UTF8.GetBytes(token));
}

/// <summary>Endpoint filter: 401 unless signed in. Puts the user id in Items["user"] and the session in Items["session"].</summary>
public sealed class SignedIn(UserAuth auth) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var http = context.HttpContext;
        if (await auth.CurrentAsync(http, http.RequestAborted) is not { } me)
            return TypedResults.Problem(Loc.T("Sign in with Google to use your own profile and holdings.", "Войдите через Google, чтобы пользоваться своим профилем и запасами."), statusCode: StatusCodes.Status401Unauthorized);
        http.Items["user"] = me.User;
        http.Items["session"] = me.Session;
        return await next(context);
    }
}

public static class HttpContextUserExtensions
{
    /// <summary>The signed-in user (only inside endpoints behind <see cref="SignedIn"/>).</summary>
    public static int UserId(this HttpContext http) => (int)http.Items["user"]!;
    public static int? SessionId(this HttpContext http) => (int?)http.Items["session"];
}

/// <summary>One-time codes that link a Telegram chat to the signed-in user who asked for the code (10 minutes).</summary>
public sealed class TelegramLinks(TimeProvider time)
{
    private readonly ConcurrentDictionary<string, (int User, DateTimeOffset Expires)> codes = new();

    /// <summary>The bot's @username once the bot has started, for the instructions on the site.</summary>
    public string? BotUsername { get; set; }

    public string NewCode(int user)
    {
        var now = time.GetUtcNow();
        foreach (var (k, v) in codes) if (v.Expires < now || v.User == user) codes.TryRemove(k, out _);
        var code = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(8));
        codes[code] = (user, now.AddMinutes(10));
        return code;
    }

    /// <returns>The user who asked for this code, or null (unknown or expired). One use.</returns>
    public int? Redeem(string code) =>
        codes.TryRemove(code.Trim().ToLowerInvariant(), out var v) && v.Expires >= time.GetUtcNow() ? v.User : null;
}
