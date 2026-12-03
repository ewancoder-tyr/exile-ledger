namespace Ledger.Core.Analytics;

/// <summary>
/// The one yardstick every page shows for an item over a span (from the current phase to the horizon's phase), so the same
/// item never gets two different headline numbers on two pages.
/// <para><see cref="Expected"/> is the headline: the past leagues' median move against holding Divines, pulled towards
/// zero when few leagues stand behind it or they disagree, then net of the cost of switching in and out of Divines. It is
/// the number every "best" list ranks by, except "where to keep wealth", which ranks by the worst league (<see cref="WorstNet"/>)
/// because that purpose is about not losing.</para>
/// <para>The raw numbers stay alongside for detail: <see cref="Median"/>, <see cref="Lo"/>..<see cref="Hi"/>, <see cref="Net"/>.</para>
/// </summary>
/// <param name="Median">Median move in Divines over past leagues (raw).</param>
/// <param name="Lo">Worst past league's move in Divines.</param>
/// <param name="Hi">Best past league's move in Divines.</param>
/// <param name="N">Past leagues behind the move.</param>
/// <param name="Agree">Share of leagues that moved the same way as the median.</param>
/// <param name="Net">The median after the switching cost.</param>
/// <param name="WorstNet">The worst league after the switching cost: what "safest" ranks by.</param>
/// <param name="Expected">The headline: the median shrunk for few or disagreeing leagues, after the switching cost.</param>
/// <param name="Confidence">"high", "medium" or "low": how much the leagues behind it agree and how many there are.</param>
public sealed record Outlook(double Median, double Lo, double Hi, int N, double Agree, double Net, double WorstNet, double Expected, string Confidence)
{
    /// <summary>A median beyond ±(e^1.5 − 1) ≈ +350% is cut back before shrinking: a handful of leagues cannot
    /// tell +500% from +2000% apart, and a few end-of-league fills would otherwise dominate every list.</summary>
    public const double LogClamp = 1.5;

    /// <summary>Round trip out of Divines and back: <see cref="StoreOfValue.SwitchCost"/>.</summary>
    public static double Cost => StoreOfValue.SwitchCost;

    /// <summary>How much of the median survives: 0 when the leagues split evenly, up to N/(N+2) when they all agree.</summary>
    public static double Shrink(int n, double agree) => n <= 0 ? 0 : Math.Max(0, 2 * agree - 1) * n / (n + 2.0);

    /// <summary>The headline move before costs (the shrunk median), in the same form <see cref="Advice"/> scores with.</summary>
    public static double ShrunkLog(double median, int n, double agree) =>
        median <= -1 ? -LogClamp * Shrink(n, agree) : Math.Clamp(Math.Log(1 + median), -LogClamp, LogClamp) * Shrink(n, agree);

    public static double AfterCost(double move) => (1 + move) * (1 - Cost) - 1;

    public static Outlook From(double median, double lo, double hi, int n, double agree)
    {
        var expected = AfterCost(Math.Exp(ShrunkLog(median, n, agree)) - 1);
        return new Outlook(median, lo, hi, n, agree, AfterCost(median), AfterCost(lo), expected, ConfidenceOf(n, agree));
    }

    public static Outlook From(AssetPrior p) => From(p.Median, p.Lo, p.Hi, p.N, p.Agree);

    /// <summary>The Divine against itself: nothing to gain, nothing to pay.</summary>
    public static Outlook Divine(int n) => new(0, 0, 0, n, 1, 0, 0, 0, ConfidenceOf(n, 1));

    /// <summary>high: 4+ leagues and 80%+ agree; medium: 3+ leagues and 60%+ agree; low otherwise.</summary>
    public static string ConfidenceOf(int n, double agree) =>
        n >= 4 && agree >= 0.8 ? "high" : n >= Decide.MinLeagues && agree >= Decide.MinAgree ? "medium" : "low";
}
