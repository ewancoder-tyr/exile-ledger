using System.Net;
using Ledger.Core;

namespace Ledger.Ingest.Cx;

public enum CxFetchKind { Ok, Head, Error }

public sealed record CxFetchResult(CxFetchKind Kind, int HttpStatus, byte[] Body, string? Error = null);

/// <summary>Typed client for the official CX history: <c>GET {base}/{realm}/{hour}</c>.</summary>
public sealed class CxClient(IHttpClientFactory factory)
{
    public const string HttpClientName = "cx";
    public static readonly Uri DefaultBase = new("https://web.poecdn.com/api/currency-exchange/");

    /// <summary>PoE1 PC has no realm segment; every other realm is a path segment.</summary>
    public static string PathFor(string realm, HourId hour) =>
        realm is "" or "pc" ? $"{hour.UnixSeconds}" : $"{realm}/{hour.UnixSeconds}";

    public async Task<CxFetchResult> GetHourAsync(string realm, HourId hour, CancellationToken ct = default)
    {
        var http = factory.CreateClient(HttpClientName);
        using var resp = await http.GetAsync(PathFor(realm, hour), HttpCompletionOption.ResponseContentRead, ct);
        var body = await resp.Content.ReadAsByteArrayAsync(ct);
        var status = (int)resp.StatusCode;

        return resp.StatusCode switch
        {
            HttpStatusCode.OK => new CxFetchResult(CxFetchKind.Ok, status, body),
            // The in-progress hour answers 404 with {"next_change_id": <same id>, "markets": []}.
            HttpStatusCode.NotFound => new CxFetchResult(CxFetchKind.Head, status, body),
            _ => new CxFetchResult(CxFetchKind.Error, status, body, $"HTTP {status} {resp.ReasonPhrase}"),
        };
    }
}
