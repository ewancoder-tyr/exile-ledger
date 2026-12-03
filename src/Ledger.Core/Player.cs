namespace Ledger.Core;

public enum Objective { Accumulate, Preserve, Burn }

/// <summary>A point in the play window, in league days ("geared and mapping by day 21").</summary>
public sealed record Milestone(string Label, int Day)
{
    public const string CampaignDone = "Campaign done";
    public const string GearedAndMapping = "Geared and mapping";

    /// <summary>A label for display: the default labels (which may sit in a saved profile in English) in the current
    /// language; anything the player typed as it is.</summary>
    public static string Display(string label) => !Loc.IsRu ? label : label switch
    {
        CampaignDone => "Кампания пройдена",
        GearedAndMapping => "Снаряжение собрано, карты",
        _ => label,
    };

    /// <summary>The label to store: a default label shown in Russian goes back to its English key, so saved profiles
    /// stay language-neutral.</summary>
    public static string Stored(string label) => label switch
    {
        "Кампания пройдена" => CampaignDone,
        "Снаряжение собрано, карты" => GearedAndMapping,
        _ => label,
    };
}

/// <summary>
/// What the player plans. Every advice screen reads it. Defaults: the newest softcore challenge league (or the
/// planned one before it shows up in the data), accumulate, gear-up at day 21, stop at day 56.
/// </summary>
/// <param name="League">League name to advise on; null = automatic (newest active softcore challenge/event league).</param>
/// <param name="PlannedLeagueName">Name shown before the planned league appears in the data (e.g. the 1.0 league).</param>
/// <param name="PlannedStartUtc">Start of the planned league; league day counts from here until the data has the league.</param>
/// <param name="StopDay">League day the player expects to stop playing; null = no end.</param>
/// <param name="CharacterLevel">Level of the character being played; filters loot advice (null = show everything).</param>
/// <param name="ActionsPerSession">How many trades the Today page may ask for per session.</param>
/// <param name="ExReserve">Exalted Orbs kept for small trades and crafting; never suggested for conversion.</param>
/// <param name="LootMinEx">A drop is worth selling to players when it is worth at least this many Exalted Orbs: the one
/// sell bar of every page (Decide's vendor line, Loot's lists, the loot filter's highlight).</param>
/// <param name="Rules">The verdict thresholds every page shares (past leagues needed, agreement, rise and fall that count,
/// liquidity); null = <see cref="Analytics.DecideRules.Default"/>.</param>
public sealed record PlayerProfile(
    string? League,
    string? PlannedLeagueName,
    DateTime? PlannedStartUtc,
    IReadOnlyList<Milestone> Milestones,
    int? StopDay,
    Objective Objective,
    int? CharacterLevel,
    int ActionsPerSession,
    double ExReserve,
    double LootMinEx,
    Analytics.DecideRules? Rules = null)
{
    public Analytics.DecideRules EffectiveRules => Rules ?? Analytics.DecideRules.Default;

    /// <summary>The defaults. Milestone labels are kept in English and shown in the reader's language
    /// (<see cref="Milestone.Display"/>).</summary>
    public static PlayerProfile Default { get; } = new(null, null, null,
        [new(Milestone.CampaignDone, 10), new(Milestone.GearedAndMapping, 21)], 56, Objective.Accumulate, null, 3, 50, 10);

    /// <summary>Items may drop up to this many levels above the character (zones run ahead of you).</summary>
    public const int LootLevelSlack = 10;
}

/// <summary>Where the advice should look ahead to.</summary>
/// <param name="Day">League day of the horizon.</param>
/// <param name="Label">What the horizon is ("Geared and mapping (day 21)", "league end (day 97)").</param>
public sealed record Horizon(double Day, string Label);

public static class Horizons
{
    /// <summary>
    /// The earliest of: the next milestone after today, the stop day, and the league's announced end. Null when none
    /// lies ahead (then the advice falls back to the next lifecycle phase).
    /// </summary>
    public static Horizon? Next(PlayerProfile profile, double ageDays, double? leagueEndDay)
    {
        var options = new List<Horizon>();
        foreach (var m in profile.Milestones)
            if (m.Day > ageDays) options.Add(new(m.Day, Loc.T($"{m.Label} (day {m.Day})", $"{Milestone.Display(m.Label)} (день {m.Day})")));
        if (profile.StopDay is { } s && s > ageDays) options.Add(new(s, Loc.T($"you stop playing (day {s})", $"вы заканчиваете играть (день {s})")));
        if (leagueEndDay is { } e && e > ageDays) options.Add(new(e, Loc.T($"league end (day {e:F0})", $"конец лиги (день {e:F0})")));
        return options.Count == 0 ? null : options.MinBy(h => h.Day);
    }

    /// <summary>
    /// The lifecycle phase to measure the move to: the phase that contains the horizon. If that is the current
    /// phase, there is no measured move inside the window (lifecycle data is per phase), and null is returned.
    /// </summary>
    public static int? TargetPhase(double ageDays, Horizon? horizon)
    {
        var now = Analytics.Lifecycle.PhaseOf(ageDays).Index;
        if (horizon is null)
            return now + 1 < Analytics.Lifecycle.Phases.Count ? now + 1 : null;
        // A horizon on a phase boundary belongs to the phase that ends there.
        var target = Analytics.Lifecycle.PhaseOf(Math.Max(0, horizon.Day - 0.01)).Index;
        return target > now ? target : null;
    }
}
