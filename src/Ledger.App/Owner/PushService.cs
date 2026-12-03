using System.Security.Cryptography;
using System.Text.Json;
using Dapper;
using Ledger.Data;
using Lib.Net.Http.WebPush;
using Lib.Net.Http.WebPush.Authentication;

namespace Ledger.App.Owner;

/// <summary>
/// Web Push to a user's browsers (the installed PWA). The VAPID key pair is generated once and kept in
/// app_secret. Payloads use the Angular service worker's notification format.
/// </summary>
public sealed class PushService(Db db, IHttpClientFactory factory, IConfiguration config, ILogger<PushService> log)
{
    public const string HttpClientName = "webpush";
    private (string Public, string Private)? keys;
    private readonly SemaphoreSlim keyGate = new(1, 1);

    public async Task<string> PublicKeyAsync(CancellationToken ct) => (await KeysAsync(ct)).Public;

    private async Task<(string Public, string Private)> KeysAsync(CancellationToken ct)
    {
        if (keys is { } k) return k;
        await keyGate.WaitAsync(ct);
        try
        {
            if (keys is { } k2) return k2;
            await using var c = await db.OpenAsync(ct);
            var stored = await c.ExecuteScalarAsync<string?>(new CommandDefinition("SELECT value FROM app_secret WHERE key = 'vapid'", cancellationToken: ct));
            if (stored is null)
            {
                using var ec = ECDsa.Create(ECCurve.NamedCurves.nistP256);
                var p = ec.ExportParameters(includePrivateParameters: true);
                var pub = B64([0x04, .. p.Q.X!, .. p.Q.Y!]);
                stored = $"{pub} {B64(p.D!)}";
                await c.ExecuteAsync(new CommandDefinition("INSERT INTO app_secret (key, value) VALUES ('vapid', @stored) ON CONFLICT DO NOTHING", new { stored }, cancellationToken: ct));
                stored = await c.ExecuteScalarAsync<string>(new CommandDefinition("SELECT value FROM app_secret WHERE key = 'vapid'", cancellationToken: ct));
                log.LogInformation("source={Source}: generated the VAPID key pair", "push");
            }
            var parts = stored!.Split(' ');
            keys = (parts[0], parts[1]);
            return keys.Value;
        }
        finally { keyGate.Release(); }
    }

    public async Task SubscribeAsync(int user, int? session, string endpoint, string p256dh, string auth, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("""
            INSERT INTO push_subscription (endpoint, p256dh, auth, user_id, session_id) VALUES (@endpoint, @p256dh, @auth, @user, @session)
            ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, user_id = excluded.user_id, session_id = excluded.session_id
            """, new { endpoint, p256dh, auth, user, session }, cancellationToken: ct));
    }

    /// <param name="user">Only a subscription of this user (null: any, for subscriptions the push service dropped).</param>
    public async Task UnsubscribeAsync(int? user, string endpoint, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        await c.ExecuteAsync(new CommandDefinition("DELETE FROM push_subscription WHERE endpoint = @endpoint AND (@user IS NULL OR user_id = @user)",
            new { endpoint, user }, cancellationToken: ct));
    }

    public async Task<int> CountAsync(int user, CancellationToken ct)
    {
        await using var c = await db.OpenAsync(ct);
        return await c.ExecuteScalarAsync<int>(new CommandDefinition(
            "SELECT count(*) FROM push_subscription WHERE user_id = @user", new { user }, cancellationToken: ct));
    }

    /// <summary>Sends a notification to every browser of the user; drops subscriptions the push service says are gone.</summary>
    /// <returns>How many browsers accepted it.</returns>
    public async Task<int> SendAsync(int user, string title, string body, string url, CancellationToken ct)
    {
        var (pub, priv) = await KeysAsync(ct);
        // The subject is a contact for the push services: the site's address, never the owner's e-mail.
        var subject = config["Ledger:PublicUrl"] is { Length: > 0 } u ? u : "https://localhost";
        var client = new PushServiceClient(factory.CreateClient(HttpClientName))
        {
            DefaultAuthentication = new VapidAuthentication(pub, priv) { Subject = subject },
        };
        var payload = JsonSerializer.Serialize(new
        {
            notification = new
            {
                title,
                body,
                icon = "/icons/icon-192.png",
                badge = "/icons/icon-192.png",
                data = new { onActionClick = new { @default = new { operation = "navigateLastFocusedOrOpen", url } } },
            },
        });
        List<(string Endpoint, string P256dh, string Auth)> subs;
        await using (var c = await db.OpenAsync(ct))
            subs = (await c.QueryAsync<(string, string, string)>(new CommandDefinition("SELECT endpoint, p256dh, auth FROM push_subscription WHERE user_id = @user", new { user }, cancellationToken: ct))).ToList();
        var sent = 0;
        foreach (var s in subs)
        {
            var sub = new PushSubscription { Endpoint = s.Endpoint, Keys = new Dictionary<string, string> { ["p256dh"] = s.P256dh, ["auth"] = s.Auth } };
            try
            {
                await client.RequestPushMessageDeliveryAsync(sub, new PushMessage(payload) { TimeToLive = 12 * 3600, Urgency = PushMessageUrgency.Normal }, ct);
                sent++;
            }
            catch (PushServiceClientException ex) when (ex.StatusCode is System.Net.HttpStatusCode.Gone or System.Net.HttpStatusCode.NotFound)
            {
                await UnsubscribeAsync(null, s.Endpoint, ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                log.LogWarning("source={Source}: delivery failed: {Error}", "push", ex.Message);
            }
        }
        return sent;
    }

    private static string B64(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
