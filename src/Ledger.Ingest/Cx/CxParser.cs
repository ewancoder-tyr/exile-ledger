using System.Text.Json;
using Ledger.Core;

namespace Ledger.Ingest.Cx;

public sealed record CxDigest(long? NextChangeId, IReadOnlyList<RawMarket> Markets, int Skipped, int NonInteger);

/// <summary>
/// Tolerant parser for one CX history hour. Unknown fields are ignored; a market missing its pair is
/// skipped and counted; missing numeric maps read as zero; non-integer numbers are rounded and counted.
/// </summary>
public static class CxParser
{
    public static CxDigest Parse(ReadOnlySpan<byte> json)
    {
        var reader = new Utf8JsonReader(json, new JsonReaderOptions { AllowTrailingCommas = true });
        using var doc = JsonDocument.ParseValue(ref reader);
        var root = doc.RootElement;

        long? next = null;
        if (root.TryGetProperty("next_change_id", out var n))
            next = n.ValueKind == JsonValueKind.Number ? n.GetInt64()
                 : n.ValueKind == JsonValueKind.String && long.TryParse(n.GetString(), out var ns) ? ns : null;

        var markets = new List<RawMarket>();
        int skipped = 0, nonInteger = 0;
        if (root.TryGetProperty("markets", out var arr) && arr.ValueKind == JsonValueKind.Array)
        {
            markets.Capacity = arr.GetArrayLength();
            foreach (var m in arr.EnumerateArray())
            {
                if (!TryPair(m, out var a, out var b) || !m.TryGetProperty("league", out var lg) || lg.ValueKind != JsonValueKind.String)
                {
                    skipped++;
                    continue;
                }

                RawSidePair Side(string name)
                {
                    if (!m.TryGetProperty(name, out var obj) || obj.ValueKind != JsonValueKind.Object) return new RawSidePair(0, 0);
                    return new RawSidePair(Num(obj, a, ref nonInteger), Num(obj, b, ref nonInteger));
                }

                markets.Add(new RawMarket(lg.GetString()!, new ItemPath(a), new ItemPath(b),
                    Side("volume_traded"), Side("lowest_stock"), Side("highest_stock"), Side("lowest_ratio"), Side("highest_ratio")));
            }
        }

        return new CxDigest(next, markets, skipped, nonInteger);
    }

    private static bool TryPair(JsonElement m, out string a, out string b)
    {
        a = b = "";
        if (m.TryGetProperty("market_pair", out var pair) && pair.ValueKind == JsonValueKind.Array && pair.GetArrayLength() == 2)
        {
            a = pair[0].GetString() ?? "";
            b = pair[1].GetString() ?? "";
        }
        else if (m.TryGetProperty("market_id", out var id) && id.ValueKind == JsonValueKind.String)
        {
            var parts = id.GetString()!.Split('|');
            if (parts.Length == 2) (a, b) = (parts[0], parts[1]);
        }
        return a.Length > 0 && b.Length > 0 && a != b;
    }

    private static long Num(JsonElement obj, string key, ref int nonInteger)
    {
        if (!obj.TryGetProperty(key, out var v) || v.ValueKind != JsonValueKind.Number) return 0;
        if (v.TryGetInt64(out var l)) return l;
        nonInteger++;
        return (long)Math.Round(v.GetDouble());
    }
}
