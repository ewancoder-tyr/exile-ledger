namespace Ledger.Core.Analytics;

/// <summary>What a patch did to an item. Market: drop rate, source or demand changed, the item itself did not.</summary>
public enum CaveatEffect { Stale, Nerf, Buff, Rework, New, Removed, Market }

/// <summary>A patch-note caveat on one item, entered by hand from patch notes.</summary>
public sealed record PatchCaveat(int Id, int? ItemId, string? UniqueName, CaveatEffect Effect, string Note, string? Source, string? Url, string? Patch, string? NoteRu = null)
{
    /// <summary>The note in the request's language (the English note when no Russian one was entered).</summary>
    public string LocalNote => Loc.T(Note, NoteRu ?? Note);
}

public static class Caveats
{
    /// <summary>Past-league history no longer describes the item: no lifecycle-based verdict for it.</summary>
    public static bool DropsHistory(CaveatEffect e) => e is CaveatEffect.Stale or CaveatEffect.Rework or CaveatEffect.Removed or CaveatEffect.New;

    public static string Text(PatchCaveat c) =>
        Loc.T($"Patch{(c.Patch is { } p ? " " + p : "")} ({c.Effect.ToString().ToLowerInvariant()}): {c.Note}",
            $"Патч{(c.Patch is { } rp ? " " + rp : "")} ({EffectRu(c.Effect)}): {c.NoteRu ?? c.Note}") +
        (DropsHistory(c.Effect) ? Loc.T(" Past leagues may not apply.", " Прошлые лиги могут быть неприменимы.") : "");

    private static string EffectRu(CaveatEffect e) => e switch
    {
        CaveatEffect.Stale => "история устарела",
        CaveatEffect.Nerf => "ослаблен",
        CaveatEffect.Buff => "усилен",
        CaveatEffect.Rework => "переработан",
        CaveatEffect.New => "новый",
        CaveatEffect.Removed => "удалён",
        CaveatEffect.Market => "спрос или предложение",
        _ => e.ToString().ToLowerInvariant(),
    };
}
