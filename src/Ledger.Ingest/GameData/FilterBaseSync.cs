using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace Ledger.Ingest.GameData;

/// <summary>
/// Keeps a local copy of NeverSink's PoE2 loot filter (MIT licensed, the most used PoE2 filter) in every strictness,
/// used as the base under the generated value layer. Checks the latest GitHub release at most once a day and
/// downloads the files only when the release changed.
/// </summary>
public sealed class FilterBaseSync(IHttpClientFactory factory, IConfiguration config, TimeProvider time, ILogger<FilterBaseSync> log)
{
    public const string HttpClientName = "github";
    private const string Repo = "NeverSinkDev/NeverSink-Filter-for-PoE2";

    /// <summary>NeverSink's strictness levels, softest first; the index is the file's number.</summary>
    public static readonly string[] Strictness = ["SOFT", "REGULAR", "SEMI-STRICT", "STRICT", "VERY-STRICT", "UBER-STRICT", "UBER-PLUS-STRICT"];

    /// <summary>Folder for filter files: Ledger:FiltersDir, else "filters" next to the raw data folder.</summary>
    public static string? Dir(IConfiguration config) =>
        config["Ledger:FiltersDir"] is { Length: > 0 } f ? f
        : config["Ledger:DataDir"] is { Length: > 0 } d ? Path.Combine(Path.GetDirectoryName(Path.GetFullPath(d))!, "filters") : null;

    public static string FileName(int level) => $"{level}-{Strictness[level]}.filter";

    /// <summary>The downloaded base filter for a strictness, or null when it is not there yet.</summary>
    public static string? BasePath(IConfiguration config, int level) =>
        Dir(config) is { } dir && level >= 0 && level < Strictness.Length && File.Exists(Path.Combine(dir, "neversink", FileName(level)))
            ? Path.Combine(dir, "neversink", FileName(level)) : null;

    /// <summary>The downloaded release tag, or null.</summary>
    public static string? Version(IConfiguration config) =>
        Dir(config) is { } dir && File.Exists(Path.Combine(dir, "neversink", "VERSION"))
            ? File.ReadAllText(Path.Combine(dir, "neversink", "VERSION")).Split('\n')[0].Trim() : null;

    /// <returns>The release tag on disk, and whether it was downloaded now.</returns>
    public async Task<(string? Tag, bool Downloaded)> SyncAsync(bool force = false, CancellationToken ct = default)
    {
        if (Dir(config) is not { } dir) return (null, false);
        var target = Path.Combine(dir, "neversink");
        var versionFile = Path.Combine(target, "VERSION");
        var have = File.Exists(versionFile) ? (await File.ReadAllTextAsync(versionFile, ct)).Split('\n') : [];
        var haveTag = have.ElementAtOrDefault(0)?.Trim();
        var allThere = Enumerable.Range(0, Strictness.Length).All(i => File.Exists(Path.Combine(target, FileName(i))));
        var checkedToday = have.ElementAtOrDefault(1)?.Trim() == time.GetUtcNow().UtcDateTime.ToString("yyyy-MM-dd");
        if (!force && allThere && checkedToday) return (haveTag, false);

        var http = factory.CreateClient(HttpClientName);
        using var release = JsonDocument.Parse(await http.GetStringAsync($"https://api.github.com/repos/{Repo}/releases/latest", ct));
        var tag = release.RootElement.GetProperty("tag_name").GetString()!;
        var downloaded = false;
        if (force || !allThere || tag != haveTag)
        {
            Directory.CreateDirectory(target);
            for (var i = 0; i < Strictness.Length; i++)
            {
                var name = Uri.EscapeDataString($"NeverSink's filter 2 - {FileName(i)}");
                var body = await http.GetByteArrayAsync($"https://raw.githubusercontent.com/{Repo}/{Uri.EscapeDataString(tag)}/{name}", ct);
                var path = Path.Combine(target, FileName(i));
                await File.WriteAllBytesAsync(path + ".tmp", body, ct);
                File.Move(path + ".tmp", path, overwrite: true);
            }
            downloaded = true;
            log.LogInformation("source={Source}: NeverSink filter {Tag} downloaded ({Count} strictness levels)", "filters", tag, Strictness.Length);
        }
        await File.WriteAllTextAsync(versionFile, $"{tag}\n{time.GetUtcNow().UtcDateTime:yyyy-MM-dd}\n", ct);
        return (tag, downloaded);
    }
}
