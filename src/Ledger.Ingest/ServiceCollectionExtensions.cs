using System.Net;
using Ledger.Data;
using Ledger.Ingest.Cx;
using Ledger.Ingest.Ninja;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Http.Resilience;

namespace Ledger.Ingest;

public static class ServiceCollectionExtensions
{
    public static string UserAgent(string contactEmail)
    {
        var version = typeof(ServiceCollectionExtensions).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";
        return $"exile-ledger/{version} (contact: {contactEmail})";
    }

    /// <summary>
    /// Registers storage and ingestion. Configuration keys (env var form in brackets):
    /// <c>ConnectionStrings:Ledger</c> [ConnectionStrings__Ledger], <c>LEDGER_CONTACT_EMAIL</c>,
    /// <c>Ledger:DataDir</c> [Ledger__DataDir], <c>Cx:Realm</c> [Cx__Realm].
    /// </summary>
    public static IServiceCollection AddLedger(this IServiceCollection services, IConfiguration config)
    {
        var cs = config.GetConnectionString("Ledger")
                 ?? "Host=localhost;Port=5433;Database=ledger;Username=ledger;Password=ledger";
        var dataDir = config["Ledger:DataDir"] ?? "data/raw";

        services.AddSingleton(TimeProvider.System);
        services.AddSingleton(_ => new Db(cs));
        services.AddSingleton(_ => new RawStore(dataDir));
        services.AddSingleton<RawHourRepository>();
        services.AddSingleton<MarketRepository>();
        services.AddSingleton<DerivedRepository>();
        services.AddSingleton<PlayerRepository>();
        services.AddSingleton<CaveatRepository>();
        services.AddSingleton<SyncStateRepository>();
        services.AddSingleton<Snapshots>();
        services.AddSingleton<Backtesting.BacktestRunner>();
//TMP         services.AddSingleton<QueryRepository>();

        var cx = new CxOptions();
        config.GetSection("Cx").Bind(cx);
        services.AddSingleton(cx);

        services.AddHttpClient(CxClient.HttpClientName, h =>
            {
                h.BaseAddress = CxClient.DefaultBase;
                h.DefaultRequestHeaders.UserAgent.ParseAdd(UserAgent(ContactEmail(config)));
                h.DefaultRequestHeaders.Accept.ParseAdd("application/json");
            })
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
            {
                AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate | DecompressionMethods.Brotli,
                AllowAutoRedirect = false,
                MaxConnectionsPerServer = 1,
            })
            .AddStandardResilienceHandler(ConfigureResilience);

        services.AddHttpClient(NinjaClient.HttpClientName, h =>
            {
                h.BaseAddress = NinjaClient.DefaultBase;
                h.DefaultRequestHeaders.UserAgent.ParseAdd(UserAgent(ContactEmail(config)));
            })
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
            {
                AutomaticDecompression = DecompressionMethods.All,
                MaxConnectionsPerServer = 1,
            })
            .AddStandardResilienceHandler(ConfigureResilience);

        services.AddSingleton<CxClient>();
        services.AddSingleton<CxNormalizer>();
        services.AddSingleton<CxIngestor>();
        services.AddHttpClient(GameData.GameDataSync.HttpClientName, h =>
            {
                h.BaseAddress = GameData.GameDataSync.DefaultBase;
                h.DefaultRequestHeaders.UserAgent.ParseAdd(UserAgent(ContactEmail(config)));
            })
            .AddStandardResilienceHandler(ConfigureResilience);
        services.AddSingleton<GameData.GameDataSync>();
        services.AddSingleton<GameData.ModTierStore>();
        services.AddSingleton<GameData.ModTierSync>();
        services.AddHttpClient(GameData.FilterBaseSync.HttpClientName, h =>
                h.DefaultRequestHeaders.UserAgent.ParseAdd(UserAgent(ContactEmail(config))))
            .AddStandardResilienceHandler(ConfigureResilience);
        services.AddSingleton<GameData.FilterBaseSync>();
        services.AddHttpClient(Scout.ScoutSync.HttpClientName, h =>
            {
                h.BaseAddress = Scout.ScoutSync.DefaultBase;
                h.DefaultRequestHeaders.UserAgent.ParseAdd(UserAgent(ContactEmail(config)));
            })
            .AddStandardResilienceHandler(ConfigureResilience);
        services.AddSingleton<Scout.ScoutSync>();
        services.AddSingleton<NinjaClient>();
        services.AddSingleton<NinjaNameMapper>();
        services.AddSingleton<Deriver>();
        return services;
    }

    private static void ConfigureResilience(HttpStandardResilienceOptions o)
    {
        // Retries 429/5xx/timeouts with exponential backoff and honours Retry-After.
        o.Retry.MaxRetryAttempts = 6;
        o.Retry.Delay = TimeSpan.FromSeconds(5);
        o.Retry.UseJitter = true;
        o.AttemptTimeout.Timeout = TimeSpan.FromSeconds(60);
        o.CircuitBreaker.SamplingDuration = TimeSpan.FromSeconds(150);
        o.TotalRequestTimeout.Timeout = TimeSpan.FromMinutes(10);
    }

    public static string ContactEmail(IConfiguration config)
    {
        var email = config["LEDGER_CONTACT_EMAIL"] ?? config["Ledger:ContactEmail"];
        if (string.IsNullOrWhiteSpace(email))
            throw new InvalidOperationException("LEDGER_CONTACT_EMAIL is not set; it is required in the User-Agent of every external request.");
        return email.Trim();
    }
}
