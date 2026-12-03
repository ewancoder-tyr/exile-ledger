namespace Ledger.Core;

/// <summary>
/// Friendly item groups from the game's own item class and tags (community export of the game data files). They
/// replace the CX folder names, which lump omens, essences, catalysts and most other things under "Currency".
/// </summary>
public static class ItemGroups
{
    public static string Of(string itemClass, IReadOnlyCollection<string> tags)
    {
        bool T(string t) => tags.Contains(t);
        switch (itemClass)
        {
            case "Omen": return "Omens";
            case "SoulCore":
                if (T("rune")) return "Runes";
                if (T("soul_core")) return "Soul Cores";
                if (T("idol")) return "Idols";
                if (T("abyssal_eye")) return "Abyssal Eyes";
                return "Soul Cores";
            case "Support Skill Gem": return "Lineage Gems";
            case "UncutSkillGemStackable" or "UncutReservationGemStackable" or "UncutSupportGemStackable": return "Uncut Gems";
            case "VaultKey": return "Vault Keys";
            case "MapFragment" or "PinnacleKeyStackable" or "PinnacleKey_OLD" or "Breachstone" or "AtlasCurrency": return "Fragments";
            case "Expedition2Logbooks": return "Expedition";
            case "IncubatorStackable": return "Incursion";
            case "StackableCurrency":
                if (T("essence")) return "Essences";
                if (T("catalyst") || T("jewel_catalyst")) return "Catalysts";
                if (tags.Any(t => t.StartsWith("verisium", StringComparison.Ordinal))) return "Verisium";
                if (tags.Any(t => t.StartsWith("expedition", StringComparison.Ordinal))) return "Expedition";
                if (T("incursion_currency")) return "Incursion";
                if (T("mushrune")) return "Mushrunes";
                if (T("currency_shard") || T("breachstone_splinter") || T("affliction_splinter")) return "Splinters";
                return "Currency";
            default: return itemClass;
        }
    }
}
