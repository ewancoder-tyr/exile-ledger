using Ledger.Core;
using Ledger.Data;
using Microsoft.Extensions.Logging;

namespace Ledger.Ingest.Cx;

/// <summary>Turns stored raw files into canonical <c>market_hour</c> rows. Re-runnable from raw files alone.</summary>
public sealed class CxNormalizer(RawStore store, RawHourRepository rawHours, MarketRepository markets, ILogger<CxNormalizer> log)
{
    public async Task<int> NormalizeAsync(string realm, HourId hour, string relativePath, CancellationToken ct = default)
    {
        var body = store.Read(relativePath);
        return await NormalizeBodyAsync(realm, hour, body, ct);
    }

    public async Task<int> NormalizeBodyAsync(string realm, HourId hour, byte[] body, CancellationToken ct = default)
    {
        var digest = CxParser.Parse(body);
        if (digest.Skipped > 0 || digest.NonInteger > 0)
            log.LogWarning("source={Source} hour={Hour}: skipped {Skipped} malformed markets, rounded {NonInteger} non-integer numbers",
                "cx", hour.UnixSeconds, digest.Skipped, digest.NonInteger);

        var rows = digest.Markets.Select(m => Canonical.ToCanonical(hour, m)).ToList();
        var (written, dup) = await markets.WriteHourAsync(realm, hour, rows, ct);
        if (dup > 0)
            log.LogWarning("source={Source} hour={Hour}: {Duplicates} duplicate market keys dropped", "cx", hour.UnixSeconds, dup);
        return written;
    }

    /// <summary>Normalizes every stored hour without <c>normalized_at</c>, oldest first.</summary>
    public async Task<(int hours, long rows)> NormalizePendingAsync(string realm, Action<int, long>? progress = null, CancellationToken ct = default)
    {
        int hours = 0;
        long rows = 0;
        while (!ct.IsCancellationRequested)
        {
            var batch = await rawHours.PendingNormalizationAsync(realm, 500, ct);
            if (batch.Count == 0) break;
            foreach (var r in batch)
            {
                rows += await NormalizeAsync(realm, r.HourId, r.FilePath!, ct);
                hours++;
                if (hours % 250 == 0) progress?.Invoke(hours, rows);
            }
        }
        return (hours, rows);
    }
}
