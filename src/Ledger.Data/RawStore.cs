using System.Security.Cryptography;
using Ledger.Core;
using ZstdSharp;

namespace Ledger.Data;

public sealed record StoredRaw(string RelativePath, byte[] Sha256, int Bytes, int StoredBytes);

/// <summary>
/// Raw CX responses as zstd files: <c>&lt;root&gt;/cx/&lt;realm&gt;/&lt;yyyy&gt;/&lt;mm&gt;/&lt;hour&gt;.json.zst</c>.
/// Files are written once, atomically, and never modified.
/// </summary>
public sealed class RawStore(string root)
{
    public string Root { get; } = Path.GetFullPath(root);

    public static string RelativePathFor(string realm, HourId hour)
    {
        var t = hour.Utc;
        return Path.Combine("cx", realm, t.ToString("yyyy"), t.ToString("MM"), $"{hour.UnixSeconds}.json.zst");
    }

    public string FullPath(string relativePath) => Path.Combine(Root, relativePath);

    public StoredRaw Write(string realm, HourId hour, byte[] body)
    {
        var rel = RelativePathFor(realm, hour);
        var full = FullPath(rel);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);

        using var compressor = new Compressor(level: 12);
        var compressed = compressor.Wrap(body).ToArray();
        var sha = SHA256.HashData(body);

        if (File.Exists(full))
        {
            // Immutable: never overwrite. If an identical file is already there, accept it.
            var existing = Read(rel);
            if (!SHA256.HashData(existing).AsSpan().SequenceEqual(sha))
                throw new InvalidOperationException($"Raw file {rel} exists with different content; refusing to overwrite.");
            return new StoredRaw(rel, sha, body.Length, (int)new FileInfo(full).Length);
        }

        var tmp = full + ".tmp";
        File.WriteAllBytes(tmp, compressed);
        File.Move(tmp, full);
        return new StoredRaw(rel, sha, body.Length, compressed.Length);
    }

    public byte[] Read(string relativePath)
    {
        using var decompressor = new Decompressor();
        var compressed = File.ReadAllBytes(FullPath(relativePath));
        return decompressor.Unwrap(compressed).ToArray();
    }
}
