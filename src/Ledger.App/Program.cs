using Ledger.App;
using Ledger.App.Api;
using Ledger.App.Owner;
using Ledger.Data;
using Ledger.Ingest;
using Ledger.Ingest.Cx;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;

Ledger.Core.Loc.PinFormatting();
var repoRoot = DotEnv.Load();
if (repoRoot is not null && Environment.GetEnvironmentVariable("Ledger__DataDir") is null)
    Environment.SetEnvironmentVariable("Ledger__DataDir", Path.Combine(repoRoot, "data", "raw"));

// `Ledger.App openapi <path>`: write the OpenAPI document (for the TypeScript client) and exit. No database needed.
var exportOpenApi = args.Length >= 2 && args[0] == "openapi" ? args[1] : null;

// Static dashboard: wwwroot in the container image; in development the Angular build output in web/dist.
var devWebRoot = repoRoot is null ? null : Path.Combine(repoRoot, "web", "dist", "web", "browser");
var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = exportOpenApi is null ? args : [],
    WebRootPath = Directory.Exists(Path.Combine(AppContext.BaseDirectory, "wwwroot")) || devWebRoot is null || !Directory.Exists(devWebRoot)
        ? null : devWebRoot,
});
builder.Logging.AddSimpleConsole(o => { o.SingleLine = true; o.TimestampFormat = "HH:mm:ss "; });
builder.Logging.AddFilter("System.Net.Http", LogLevel.Warning);
builder.Logging.AddFilter("Polly", LogLevel.Warning);
builder.Services.AddLedger(builder.Configuration);
builder.Services.AddSingleton<Queries>();
builder.Services.AddHttpContextAccessor();
builder.Services.AddSingleton<PlayerApi>();
builder.Services.AddSingleton(_ =>
{
    using var stream = typeof(PlayerApi).Assembly.GetManifestResourceStream("related-items.json");
    return stream is null ? Ledger.Core.Analytics.RelatedCatalog.Empty : Ledger.Core.Analytics.RelatedCatalog.Parse(new StreamReader(stream).ReadToEnd());
});
builder.Services.AddSingleton<DataHealthApi>();
builder.Services.AddSingleton<Ledger.App.Owner.UserAuth>();
builder.Services.AddSingleton<Ledger.App.Owner.TelegramLinks>();
builder.Services.AddSingleton<Ledger.App.Owner.PushService>();
builder.Services.AddHttpClient(Ledger.App.Owner.PushService.HttpClientName);
builder.Services.AddOpenApi();
// Strict numbers: the web defaults allow numbers as strings, which makes OpenAPI type every number as number|string.
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.Strict);

// OpenTelemetry metrics (ingest lag, fetch counters, HTTP, runtime) over OTLP, only when an endpoint is configured.
if (!string.IsNullOrEmpty(builder.Configuration["OTEL_EXPORTER_OTLP_ENDPOINT"]))
{
    builder.Services.AddOpenTelemetry()
        .ConfigureResource(r => r.AddService("exile-ledger"))
        .WithMetrics(m => m
            .AddMeter(CxIngestor.Meter.Name)
            .AddAspNetCoreInstrumentation()
            .AddHttpClientInstrumentation()
            .AddRuntimeInstrumentation()
            .AddOtlpExporter());
}

var runWorkers = exportOpenApi is null && builder.Configuration.GetValue("Ledger:RunWorkers", false);
if (runWorkers)
{
    builder.Services.AddHostedService<CxTailWorker>();
    builder.Services.AddHostedService<NinjaWorker>();
    builder.Services.AddHostedService<ScoutWorker>();
    if (Ledger.App.Telegram.TelegramBot.Token(builder.Configuration) is { } token)
    {
        // No HTTP logging for this client: the token is part of every request path.
        builder.Services.AddHttpClient(Ledger.App.Telegram.TelegramBot.HttpClientName, h =>
            {
                h.BaseAddress = new Uri($"https://api.telegram.org/bot{token}/");
                h.Timeout = TimeSpan.FromSeconds(75); // long poll waits up to 50 s
            })
            .RemoveAllLoggers();
        builder.Services.AddHostedService<Ledger.App.Telegram.TelegramBot>();
    }
}
if (exportOpenApi is not null) builder.WebHost.UseUrls("http://127.0.0.1:0");

var app = builder.Build();

if (exportOpenApi is null)
{
    app.Services.GetRequiredService<Db>().Migrate(m => app.Logger.LogInformation("{Migration}", m));
    app.Services.GetRequiredService<CxIngestor>().RegisterMetrics();
    app.Services.GetRequiredService<Ledger.App.Owner.UserAuth>().Start();
}

app.MapOpenApi();
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    // Files that decide which app version a device runs must always be revalidated; hashed bundles can be cached forever.
    OnPrepareResponse = f =>
    {
        var name = f.File.Name;
        f.Context.Response.Headers.CacheControl =
            name is "index.html" or "ngsw.json" or "ngsw-worker.js" or "safety-worker.js" or "manifest.webmanifest" ? "no-cache"
            : System.Text.RegularExpressions.Regex.IsMatch(name, @"-[A-Za-z0-9_]{8}\.(js|css)$") ? "public, max-age=31536000, immutable"
            : "public, max-age=3600";
    },
    ContentTypeProvider = new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider { Mappings = { [".webmanifest"] = "application/manifest+json" } },
});

// The language of server-written sentences: the SPA sends X-Lang with every request; a plain link (loot filter download)
// can carry ?lang=. Only the UI culture changes (see Loc), so number formatting is untouched. English when absent.
app.Use(async (http, next) =>
{
    var lang = Ledger.Core.Loc.Parse(http.Request.Headers["X-Lang"].FirstOrDefault()) ?? Ledger.Core.Loc.Parse(http.Request.Query["lang"].FirstOrDefault());
    // The unit everything is counted and judged in (see Unit): Divines, or Exalted for a player without a Divine yet.
    var unit = Ledger.Core.Unit.Parse(http.Request.Headers["X-Unit"].FirstOrDefault()) ?? Ledger.Core.Unit.Parse(http.Request.Query["unit"].FirstOrDefault());
    using (Ledger.Core.Loc.Use(lang))
    using (Ledger.Core.Unit.Use(unit)) await next(http);
});

var api = app.MapGroup("/api");
api.MapGet("/status", (Queries q, CancellationToken ct) => q.StatusAsync(ct));
api.MapGet("/leagues", (Queries q, CancellationToken ct) => q.LeaguesAsync(ct));
api.MapGet("/leagues/{leagueId:int}/overview", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<OverviewDto>, Microsoft.AspNetCore.Http.HttpResults.NotFound, Microsoft.AspNetCore.Http.HttpResults.BadRequest<string>>> (int leagueId, Queries q, CancellationToken ct, double? minVolDiv, string? window) =>
{
    if (Ledger.Core.Analytics.MoverWindow.Parse(window) is not { } w)
        return TypedResults.BadRequest($"window must be one of {string.Join(", ", Ledger.Core.Analytics.MoverWindow.All.Select(x => x.Key))}");
    return await q.OverviewAsync(leagueId, minVolDiv ?? 5, w, ct) is { } o ? TypedResults.Ok(o) : TypedResults.NotFound();
});
api.MapGet("/leagues/{leagueId:int}/advice", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<AdviceDto>, Microsoft.AspNetCore.Http.HttpResults.NotFound, Microsoft.AspNetCore.Http.HttpResults.BadRequest<string>>> (int leagueId, Queries q, CancellationToken ct, string? mode, double? minVolDiv, int? top) =>
{
    mode ??= "now";
    if (mode is not ("now" or "launch")) return TypedResults.BadRequest("mode must be now or launch");
    return await q.AdviceAsync(leagueId, mode, minVolDiv ?? 20, Math.Clamp(top ?? 8, 1, 25), ct) is { } a ? TypedResults.Ok(a) : TypedResults.NotFound();
});
api.MapGet("/leagues/{leagueId:int}/items", (int leagueId, Queries q, CancellationToken ct, int? maxAgeHours) =>
    q.ItemsAsync(leagueId, maxAgeHours ?? 24 * 7, ct));
api.MapGet("/leagues/{leagueId:int}/exchange", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<ExchangeDto>, Microsoft.AspNetCore.Http.HttpResults.NotFound>> (int leagueId, Queries q, CancellationToken ct) =>
    await q.ExchangeAsync(leagueId, ct) is { } x ? TypedResults.Ok(x) : TypedResults.NotFound());
api.MapGet("/leagues/{leagueId:int}/index/{name}", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<IReadOnlyList<PointDto>>, Microsoft.AspNetCore.Http.HttpResults.NotFound>> (int leagueId, string name, Queries q, CancellationToken ct) =>
    Queries.IndexNames.Contains(name) ? TypedResults.Ok(await q.IndexAsync(leagueId, name, ct)) : TypedResults.NotFound());
api.MapGet("/leagues/{leagueId:int}/curve/{series}", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<CurveDto>, Microsoft.AspNetCore.Http.HttpResults.NotFound>> (int leagueId, string series, Queries q, CancellationToken ct) =>
    Deriver.CurveSeries.Contains(series) && await q.CurveAsync(leagueId, series, ct) is { } c ? TypedResults.Ok(c) : TypedResults.NotFound());
api.MapGet("/leagues/{leagueId:int}/items/{itemId:int}", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<ItemDetailDto>, Microsoft.AspNetCore.Http.HttpResults.NotFound>> (int leagueId, int itemId, Queries q, CancellationToken ct) =>
    await q.ItemAsync(leagueId, itemId, ct) is { } i ? TypedResults.Ok(i) : TypedResults.NotFound());
api.MapGet("/leagues/{leagueId:int}/items/{itemId:int}/candles", (int leagueId, int itemId, Queries q, CancellationToken ct, string? interval, string? numeraire) =>
    q.CandlesAsync(leagueId, itemId, interval ?? "4h", numeraire ?? "div", ct));
api.MapGet("/leagues/{leagueId:int}/items/{itemId:int}/stats", (int leagueId, int itemId, Queries q, CancellationToken ct) =>
    q.StatsAsync(leagueId, itemId, ct));
api.MapGet("/lifecycle", (Queries q, CancellationToken ct, bool? hardcore) => q.LifecycleAsync(hardcore ?? false, ct));
api.MapGet("/lifecycle/{itemId:int}", (int itemId, Queries q, CancellationToken ct, bool? hardcore) =>
    q.LifecycleItemAsync(itemId, hardcore ?? false, ct));
api.MapGet("/lifecycle/{itemId:int}/curves", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<LeagueCurvesDto>, Microsoft.AspNetCore.Http.HttpResults.NotFound>> (int itemId, Queries q, CancellationToken ct, bool? hardcore) =>
    await q.LeagueCurvesAsync(itemId, hardcore ?? false, ct) is { } c ? TypedResults.Ok(c) : TypedResults.NotFound());

api.MapGet("/longterm", (Queries q, CancellationToken ct, bool? hardcore, string? segment) =>
    q.LongTermAsync(hardcore ?? false, segment ?? "permanent", ct));

// ---- Player: profile, holdings, Today, loot ----
api.MapGet("/item-names", (PlayerApi p, CancellationToken ct) => p.ItemNamesListAsync(ct));

// Personal: profile, holdings, Today, loot, filter, push. Needs a signed-in user (see Owner/UserAuth.cs).
var me = api.MapGroup("").AddEndpointFilter<Ledger.App.Owner.SignedIn>();
// The resolved view context (league, span, rules): public, a signed-in user's own profile when signed in. Every endpoint
// below also reads the context bar's query parameters (see ViewQuery).
api.MapGet("/context", async (HttpContext http, PlayerApi p, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
    (await p.ContextAsync((await auth.CurrentAsync(http, ct))?.User, ct)).Dto);
me.MapGet("/profile", (HttpContext http, PlayerApi p, CancellationToken ct) => p.ProfileAsync(http.UserId(), ct));
me.MapPut("/profile", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<ProfileDto>, Microsoft.AspNetCore.Http.HttpResults.BadRequest<string>>> (ProfileDto body, HttpContext http, PlayerApi p, CancellationToken ct) =>
    await p.SaveProfileAsync(http.UserId(), body, ct) is { } error ? TypedResults.BadRequest(error) : TypedResults.Ok(await p.ProfileAsync(http.UserId(), ct)));
me.MapGet("/holdings", (HttpContext http, PlayerApi p, CancellationToken ct) => p.HoldingsAsync(http.UserId(), ct));
me.MapPut("/holdings", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<HoldingsDto>, Microsoft.AspNetCore.Http.HttpResults.BadRequest<string>>> (SaveHoldingsDto body, HttpContext http, PlayerApi p, CancellationToken ct) =>
    await p.SaveHoldingsAsync(http.UserId(), body, ct) is { } error ? TypedResults.BadRequest(error) : TypedResults.Ok(await p.HoldingsAsync(http.UserId(), ct)));
me.MapPost("/holdings/parse", (ParseTextDto body, PlayerApi p, CancellationToken ct) => p.ParseAsync(body.Text, ct));
me.MapGet("/today", (HttpContext http, PlayerApi p, CancellationToken ct) => p.TodayAsync(http.UserId(), ct));
me.MapGet("/loot", (HttpContext http, PlayerApi p, CancellationToken ct, int? level) => p.LootAsync(http.UserId(), level, ct));
me.MapPost("/pricecheck", (ParseTextDto body, HttpContext http, PlayerApi p, CancellationToken ct) => p.PriceCheckAsync(http.UserId(), body.Text, ct));
me.MapGet("/lootfilter/info", (HttpContext http, PlayerApi p, CancellationToken ct) => p.LootFilterInfoAsync(http.UserId(), ct));
me.MapGet("/lootfilter/preview", (HttpContext http, PlayerApi p, CancellationToken ct, double? minEx, double? t1, double? t2, double? t3) =>
    p.LootFilterPreviewAsync(http.UserId(), minEx, t1, t2, t3, ct));
me.MapGet("/lootfilter", async (HttpContext http, PlayerApi p, CancellationToken ct, double? minEx, int? strictness, double? t1, double? t2, double? t3) =>
{
    var (text, _) = await p.LootFilterAsync(http.UserId(), minEx, ct, strictness, t1, t2, t3);
    return Results.File(System.Text.Encoding.UTF8.GetBytes(text), "text/plain; charset=utf-8", "exile-ledger.filter");
}).Produces<string>(200, "text/plain");
me.MapPost("/lootfilter/install", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<string>, Microsoft.AspNetCore.Http.HttpResults.BadRequest<string>>> (HttpContext http, PlayerApi p, CancellationToken ct, double? minEx, int? strictness, double? t1, double? t2, double? t3) =>
{
    // Writes the filter into the game's filter folder when the host runs on the gaming machine (a plain file write).
    if (p.FilterOutputPath is not { } path) return TypedResults.BadRequest(Ledger.Core.Loc.T("Ledger__FilterOutputPath is not configured; download the file instead.", "Ledger__FilterOutputPath не настроен; скачайте файл."));
    var (text, _) = await p.LootFilterAsync(http.UserId(), minEx, ct, strictness, t1, t2, t3);
    await File.WriteAllTextAsync(path + ".tmp", text, ct);
    File.Move(path + ".tmp", path, overwrite: true);
    return TypedResults.Ok(path);
});

// ---- Sign-in, sessions, Telegram link, push ----
api.MapGet("/auth/config", (Ledger.App.Owner.UserAuth auth) => new AuthConfigDto(auth.GoogleClientId, auth.Disabled));
api.MapPost("/auth/google", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<MeDto>, Microsoft.AspNetCore.Http.HttpResults.UnauthorizedHttpResult>> (GoogleSignInDto body, HttpContext http, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
    await auth.SignInAsync(http, body.Credential, body.Label, ct) is { } u ? TypedResults.Ok(new MeDto(true, u.Name, auth.Disabled, u.Lang, u.Unit)) : TypedResults.Unauthorized());
api.MapPost("/auth/signout", async (HttpContext http, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
{
    await auth.SignOutAsync(http, (await auth.CurrentAsync(http, ct))?.Session, ct);
    return TypedResults.NoContent();
});
api.MapGet("/me", async (HttpContext http, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
    await auth.CurrentAsync(http, ct) is { } cur && await auth.UserAsync(cur.User, ct) is { } u
        ? new MeDto(true, u.Name, auth.Disabled, u.Lang, u.Unit) : new MeDto(false, null, auth.Disabled, null, null));
me.MapPut("/me/lang", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.NoContent, Microsoft.AspNetCore.Http.HttpResults.BadRequest<string>>> (LangDto body, HttpContext http, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
{
    if (Ledger.Core.Loc.Parse(body.Lang) is not { } lang || lang != body.Lang) return TypedResults.BadRequest("lang must be \"en\" or \"ru\"");
    await auth.SetLangAsync(http.UserId(), lang, ct);
    return TypedResults.NoContent();
});
me.MapPut("/me/unit", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.NoContent, Microsoft.AspNetCore.Http.HttpResults.BadRequest<string>>> (UnitDto body, HttpContext http, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
{
    if (Ledger.Core.Unit.Parse(body.Unit) is not { } unit) return TypedResults.BadRequest("unit must be \"div\", \"ex\" or \"chaos\"");
    await auth.SetUnitAsync(http.UserId(), unit, ct);
    return TypedResults.NoContent();
});
me.MapDelete("/me", async (HttpContext http, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
{
    await auth.DeleteUserAsync(http.UserId(), ct);
    await auth.SignOutAsync(http, null, ct);
    return TypedResults.NoContent();
});
me.MapGet("/me/sessions", async (HttpContext http, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
    (await auth.SessionsAsync(http.UserId(), ct)).Select(s => new SessionDto(s.Id, s.Label, Unix(s.CreatedAt), Unix(s.LastSeenAt), s.Id == http.SessionId())).ToList());
me.MapDelete("/me/sessions/{id:int}", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.NoContent, Microsoft.AspNetCore.Http.HttpResults.NotFound>> (int id, HttpContext http, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
    await auth.RevokeAsync(http.UserId(), id, ct) ? TypedResults.NoContent() : TypedResults.NotFound());
me.MapGet("/me/telegram", async (HttpContext http, Ledger.App.Owner.TelegramLinks links, Db db, CancellationToken ct) =>
{
    await using var c = await db.OpenAsync(ct);
    var linked = await Dapper.SqlMapper.ExecuteScalarAsync<int>(c, new Dapper.CommandDefinition("SELECT count(*) FROM telegram_link WHERE user_id = @u", new { u = http.UserId() }, cancellationToken: ct)) > 0;
    return new TelegramStatusDto(Ledger.App.Telegram.TelegramBot.Token(app.Configuration) is not null, links.BotUsername, linked);
});
me.MapPost("/me/telegram/link", (HttpContext http, Ledger.App.Owner.TelegramLinks links) =>
    new TelegramLinkDto(links.NewCode(http.UserId()), links.BotUsername, 600));
me.MapDelete("/me/telegram", async (HttpContext http, Db db, CancellationToken ct) =>
{
    await using var c = await db.OpenAsync(ct);
    await Dapper.SqlMapper.ExecuteAsync(c, new Dapper.CommandDefinition("DELETE FROM telegram_link WHERE user_id = @u", new { u = http.UserId() }, cancellationToken: ct));
    return TypedResults.NoContent();
});
api.MapGet("/push/key", async (Ledger.App.Owner.PushService push, CancellationToken ct) => new PushKeyDto(await push.PublicKeyAsync(ct)));
me.MapPost("/push/subscribe", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.NoContent, Microsoft.AspNetCore.Http.HttpResults.BadRequest<string>>> (PushSubscriptionDto body, HttpContext http, Ledger.App.Owner.PushService push, CancellationToken ct) =>
{
    if (!Uri.TryCreate(body.Endpoint, UriKind.Absolute, out var u) || u.Scheme != "https") return TypedResults.BadRequest("endpoint must be an https URL");
    if (string.IsNullOrEmpty(body.P256dh) || string.IsNullOrEmpty(body.Auth)) return TypedResults.BadRequest("keys missing");
    await push.SubscribeAsync(http.UserId(), http.SessionId(), body.Endpoint, body.P256dh, body.Auth, ct);
    return TypedResults.NoContent();
});
me.MapPost("/push/unsubscribe", async (PushSubscriptionDto body, HttpContext http, Ledger.App.Owner.PushService push, CancellationToken ct) =>
{
    await push.UnsubscribeAsync(http.UserId(), body.Endpoint, ct);
    return TypedResults.NoContent();
});
me.MapPost("/push/test", async (HttpContext http, Ledger.App.Owner.PushService push, CancellationToken ct) =>
    new PushTestDto(await push.SendAsync(http.UserId(), "exile-ledger", Ledger.Core.Loc.T("Test notification: push works on this device.", "Тестовое уведомление: push работает на этом устройстве."), "/", ct)));

// Backtest: how good the predictions were on past leagues (overall, per span, per item).
api.MapGet("/backtest", (Queries q, CancellationToken ct) => q.BacktestAsync(ct));
api.MapGet("/backtest/item/{itemId:int}", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<ItemTrackDto>, Microsoft.AspNetCore.Http.HttpResults.NotFound>> (int itemId, Queries q, CancellationToken ct) =>
    await q.CurrencyTrackAsync(itemId, ct) is { } t ? TypedResults.Ok(t) : TypedResults.NotFound());
api.MapGet("/backtest/unique", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<ItemTrackDto>, Microsoft.AspNetCore.Http.HttpResults.NotFound>> (string name, string? baseType, Queries q, CancellationToken ct) =>
    await q.UniqueTrackAsync(name, baseType, ct) is { } t ? TypedResults.Ok(t) : TypedResults.NotFound());
// Patch-note caveats, entered by hand (ledger caveat …).
api.MapGet("/caveats", (PlayerApi p, CancellationToken ct) => p.CaveatsAsync(ct));
// Where to keep wealth over your horizon (public; a signed-in user's own horizon when signed in).
api.MapGet("/store", async (HttpContext http, PlayerApi p, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
    await p.StoreAsync((await auth.CurrentAsync(http, ct))?.User, ct));
// Data health: every background source, its newest data, last runs and holes (public).
api.MapGet("/health/data", (DataHealthApi h, CancellationToken ct) => h.HealthAsync(ct));
// Decide: every asset (currency, uniques, non-unique bases) with one verdict against the same yardstick. Span and rules
// come from the context bar's query parameters (league, from, to, minSellEx, minLeagues, minAgree, holdMove, fallMove, minVol).
api.MapGet("/decide", async (HttpContext http, PlayerApi p, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
    await p.DecideAsync((await auth.CurrentAsync(http, ct))?.User, ct));
// Find: one search over everything (a name, a Decide key, or an item pasted from the game) and one consolidated dossier.
api.MapGet("/lookup", async (string? q, string? key, HttpContext http, PlayerApi p, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
    await p.LookupAsync((await auth.CurrentAsync(http, ct))?.User, q, key, ct));
api.MapGet("/lookup/index", async (HttpContext http, PlayerApi p, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
    await p.LookupIndexAsync((await auth.CurrentAsync(http, ct))?.User, ct));
// Stash-search text for the items one verdict names (Scalpel's regex tool, done here): the player pastes it.
api.MapGet("/stashsearch", async (string? verdict, bool? held, string? kind, HttpContext http, PlayerApi p, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
    await p.StashSearchAsync((await auth.CurrentAsync(http, ct))?.User, verdict, held ?? false, kind, ct));
// Purchasing power by league age for up to eight assets (keys from /decide, comma-separated).
api.MapGet("/compare", async (string keys, HttpContext http, PlayerApi p, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
    await p.CompareAsync((await auth.CurrentAsync(http, ct))?.User, keys.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries), ct));
api.MapGet("/uniques", async (HttpContext http, PlayerApi p, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
    await p.UniquesAsync((await auth.CurrentAsync(http, ct))?.User, ct));
api.MapGet("/uniques/history", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<UniqueHistoryDto>, Microsoft.AspNetCore.Http.HttpResults.NotFound>> (string key, PlayerApi p, CancellationToken ct) =>
    await p.UniqueHistoryAsync(key, ct) is { } h ? TypedResults.Ok(h) : TypedResults.NotFound());
api.MapGet("/leagues/{leagueId:int}/screener", async Task<Microsoft.AspNetCore.Http.HttpResults.Results<Microsoft.AspNetCore.Http.HttpResults.Ok<ScreenerDto>, Microsoft.AspNetCore.Http.HttpResults.NotFound>> (int leagueId, HttpContext http, PlayerApi p, Ledger.App.Owner.UserAuth auth, CancellationToken ct) =>
    await p.ScreenerAsync((await auth.CurrentAsync(http, ct))?.User, leagueId, ct) is { } s ? TypedResults.Ok(s) : TypedResults.NotFound());

// The app page itself (any client route) must always be revalidated, or a browser keeps running an old version.
app.MapFallbackToFile("index.html", new StaticFileOptions { OnPrepareResponse = f => f.Context.Response.Headers.CacheControl = "no-cache" });

static long Unix(DateTime d) => new DateTimeOffset(DateTime.SpecifyKind(d, DateTimeKind.Utc)).ToUnixTimeSeconds();

if (exportOpenApi is not null)
{
    await app.StartAsync();
    var url = app.Urls.First();
    using var http = new HttpClient();
    var doc = await http.GetStringAsync($"{url}/openapi/v1.json");
    await File.WriteAllTextAsync(exportOpenApi, doc);
    await app.StopAsync();
    Console.WriteLine($"wrote {exportOpenApi}");
    return;
}

app.Run();
