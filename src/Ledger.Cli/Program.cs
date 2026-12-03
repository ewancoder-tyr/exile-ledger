using Ledger.Cli;
using Ledger.Data;
using Ledger.Ingest;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

Ledger.Core.Loc.PinFormatting();
var repoRoot = DotEnv.Load();
if (repoRoot is not null && Environment.GetEnvironmentVariable("Ledger__DataDir") is null)
    Environment.SetEnvironmentVariable("Ledger__DataDir", Path.Combine(repoRoot, "data", "raw"));

var builder = Host.CreateApplicationBuilder(new HostApplicationBuilderSettings { DisableDefaults = false, Args = [] });
builder.Logging.ClearProviders();
builder.Logging.AddSimpleConsole(o => { o.SingleLine = true; o.TimestampFormat = "HH:mm:ss "; });
builder.Logging.SetMinimumLevel(LogLevel.Information);
builder.Logging.AddFilter("System.Net.Http", LogLevel.Warning);
builder.Logging.AddFilter("Polly", LogLevel.Warning);
builder.Services.AddLedger(builder.Configuration);
using var host = builder.Build();

using var cts = new CancellationTokenSource();
Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); };

var cmd = new Commands(host.Services, Console.Out);
if (args.Length == 0 || args[0] is "-h" or "--help" or "help")
{
    Commands.PrintHelp(Console.Out);
    return 0;
}

host.Services.GetRequiredService<Db>().Migrate(Console.WriteLine);
try
{
    return await cmd.RunAsync(args, cts.Token);
}
catch (OperationCanceledException)
{
    Console.WriteLine("cancelled");
    return 130;
}
