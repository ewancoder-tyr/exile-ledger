namespace Ledger.Core;

/// <summary>How current a data source is: <see cref="Ok"/> new enough, <see cref="Behind"/> older than it should be,
/// <see cref="Failing"/> older and its last run failed, <see cref="Waiting"/> no data yet.</summary>
public enum Freshness { Ok, Behind, Failing, Waiting }

public static class DataHealth
{
    /// <summary>The source's state from its newest data point and its last runs.</summary>
    /// <param name="maxAge">How old the newest data may be when everything works (source cadence plus its own delay).</param>
    public static Freshness Of(DateTimeOffset now, DateTimeOffset? newest, TimeSpan maxAge, DateTimeOffset? lastSuccess, DateTimeOffset? lastErrorAt)
    {
        var failing = lastErrorAt is { } e && (lastSuccess is null || e > lastSuccess);
        if (newest is null) return failing ? Freshness.Failing : Freshness.Waiting;
        if (now - newest.Value <= maxAge) return Freshness.Ok;
        return failing ? Freshness.Failing : Freshness.Behind;
    }
}
