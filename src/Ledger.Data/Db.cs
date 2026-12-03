using System.Reflection;
using Dapper;
using DbUp;
using Npgsql;

namespace Ledger.Data;

public sealed class Db : IAsyncDisposable
{
    static Db()
    {
        DefaultTypeMap.MatchNamesWithUnderscores = true;
    }

    public Db(string connectionString)
    {
        ConnectionString = connectionString;
        DataSource = NpgsqlDataSource.Create(connectionString);
    }

    public string ConnectionString { get; }
    public NpgsqlDataSource DataSource { get; }

    public async Task<NpgsqlConnection> OpenAsync(CancellationToken ct = default) =>
        await DataSource.OpenConnectionAsync(ct);

    /// <summary>Applies embedded SQL migrations (DbUp, journal in <c>schemaversions</c>).</summary>
    public void Migrate(Action<string>? log = null)
    {
        EnsureDatabase.For.PostgresqlDatabase(ConnectionString, new DbUp.Engine.Output.NoOpUpgradeLog());
        var upgrader = DeployChanges.To
            .PostgresqlDatabase(ConnectionString)
            .WithScriptsEmbeddedInAssembly(Assembly.GetExecutingAssembly(), s => s.EndsWith(".sql", StringComparison.Ordinal))
            .WithTransactionPerScript()
            .LogToNowhere()
            .Build();

        var scripts = upgrader.GetScriptsToExecute();
        foreach (var s in scripts) log?.Invoke($"migration: {s.Name}");
        var result = upgrader.PerformUpgrade();
        if (!result.Successful)
            throw new InvalidOperationException($"Migration {result.ErrorScript?.Name} failed", result.Error);
    }

    public ValueTask DisposeAsync() => DataSource.DisposeAsync();
}
