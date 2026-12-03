using System.Globalization;
using Ledger.Core.Analytics;

namespace Ledger.App.Api;

/// <summary>
/// The view context the dashboard's context bar sets, sent as query parameters on every API call so all pages show the same
/// league, span and rules: <c>league</c> (league id; omitted = the profile's league), <c>from</c> and <c>to</c> (lifecycle
/// phase indices; omitted = now → the player's horizon), and the rule overrides <c>minSellEx</c>, <c>minLeagues</c>,
/// <c>minAgree</c>, <c>holdMove</c>, <c>fallMove</c>, <c>minVol</c> (omitted = the profile's rules). Read once per request by
/// <see cref="PlayerApi.ContextAsync"/>; calls outside a request (Telegram) see no overrides.
/// </summary>
public sealed record ViewQuery(int? League, int? From, int? To, double? MinSellEx, int? MinLeagues, double? MinAgree, double? HoldMove, double? FallMove,
    double? MinVolDiv)
{
    public static readonly ViewQuery None = new(null, null, null, null, null, null, null, null, null);

    public bool HasSpan => From is not null || To is not null;

    public static ViewQuery Parse(IQueryCollection? q)
    {
        if (q is null || q.Count == 0) return None;
        int? I(string k) => int.TryParse(q[k], NumberStyles.Integer, CultureInfo.InvariantCulture, out var v) ? v : null;
        double? D(string k) => double.TryParse(q[k], NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && double.IsFinite(v) ? v : null;
        int? Phase(string k) => I(k) is { } p && p >= 0 && p < Lifecycle.Phases.Count ? p : null;
        return new(I("league"), Phase("from"), Phase("to"), D("minSellEx"), I("minLeagues"), D("minAgree"), D("holdMove"), D("fallMove"), D("minVol"));
    }

    /// <summary>The profile's rules with any overrides from the query applied.</summary>
    public DecideRules Apply(DecideRules r) => (r with
    {
        MinLeagues = MinLeagues ?? r.MinLeagues, MinAgree = MinAgree ?? r.MinAgree, HoldMove = HoldMove ?? r.HoldMove,
        FallMove = FallMove ?? r.FallMove, MinVolDiv = MinVolDiv ?? r.MinVolDiv,
    }).Clamp();
}
