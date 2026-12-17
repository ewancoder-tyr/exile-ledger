namespace Ledger.Core;

/// <summary>
/// The currency the current answer is counted in: Divine Orbs (the default), Exalted Orbs (for a player who does not own a
/// Divine yet) or Chaos Orbs. It is the yardstick, not only the label: prices, past-league moves and verdicts are all measured
/// against holding it.
/// </summary>
/// <remarks>
/// Flows with the async call like <see cref="Loc"/>: the API sets it per request from the <c>X-Unit</c> header (or
/// <c>?unit=</c>). The Telegram bot sets it from the account. Workers and the advice log never do: the log stays in Divines, and the
/// backtest and derive jobs compute every unit side by side.
/// <para>Each unit gives the three anchors a role: the <b>yardstick</b>, the <b>other</b> one (shown next to it) and the
/// <b>third</b>. Div: (Div, Ex, Chaos). Ex: (Ex, Div, Chaos). Chaos: (Chaos, Ex, Div). Analytics written for Divines run
/// unchanged on values rotated into these roles (<see cref="Rotate"/>).</para>
/// <para>API contract: DTO fields named "…Div" are in this unit; their "…Ex" partners are in the other one
/// (<see cref="OtherShort"/>); "…Chaos" ones, where they exist, in the third. <c>exPerDiv</c> is always the real rate,
/// Exalted per Divine, and <c>chaosPerDiv</c> Chaos per Divine.</para>
/// </remarks>
public static class Unit
{
    public const string Div = "div";
    public const string Ex = "ex";
    public const string Chaos = "chaos";
    public static readonly string[] All = [Div, Ex, Chaos];

    private static readonly AsyncLocal<string?> Code = new();

    public static string Current => Code.Value ?? Div;
    public static bool IsDiv => Current == Div;
    public static bool IsEx => Current == Ex;
    public static bool IsChaos => Current == Chaos;
    /// <summary>The other anchor's code: Ex, or Div when Exalted is the unit.</summary>
    public static string OtherCode => IsEx ? Div : Ex;
    public static string ThirdCode => IsChaos ? Div : Chaos;

    /// <summary>"Div", "Ex" or "Chaos".</summary>
    public static string Short => ShortOf(Current);
    public static string OtherShort => ShortOf(OtherCode);
    public static string ThirdShort => ShortOf(ThirdCode);
    /// <summary>"Divines", "Exalts" or "Chaos Orbs", for English sentences.</summary>
    public static string Plural => IsEx ? "Exalts" : IsChaos ? "Chaos Orbs" : "Divines";
    /// <summary>"Divine", "Exalted" or "Chaos" (also the indeclinable Russian form).</summary>
    public static string One => IsEx ? "Exalted" : IsChaos ? "Chaos" : "Divine";
    public static string Orb => One + " Orb";

    public static string ShortOf(string code) => code switch { Ex => "Ex", Chaos => "Chaos", _ => "Div" };

    /// <summary>The yardstick's item id.</summary>
    public static T Yardstick<T>(T divine, T exalted, T chaos) => IsEx ? exalted : IsChaos ? chaos : divine;
    /// <summary>The three anchors in this unit's roles: (yardstick, other, third).</summary>
    public static (T Yard, T Other, T Third) Roles<T>(T divine, T exalted, T chaos) =>
        IsEx ? (exalted, divine, chaos) : IsChaos ? (chaos, exalted, divine) : (divine, exalted, chaos);
    /// <summary>Values given as (Div, Ex, Chaos), rotated into (yardstick, other, third).</summary>
    public static (double Yard, double Other, double Third) Rotate(double div, double ex, double chaos) => Roles(div, ex, chaos);

    /// <summary>Units per Divine. Without a usable rate nothing can be converted: 1.</summary>
    public static double PerDiv(Rates r) => PerDivOf(Current, r);
    public static double PerDivOf(string code, Rates r)
    {
        var v = code switch { Ex => r.ExPerDiv, Chaos => r.ChaosPerDiv, _ => 1 };
        return v is { } x && double.IsFinite(x) && x > 0 ? x : 1;
    }

    public static double FromDiv(double div, Rates r) => div * PerDiv(r);
    public static double FromEx(double ex, Rates r) => IsEx ? ex : r.ExPerDiv is > 0 ? ex / r.ExPerDiv.Value * PerDiv(r) : 0;
    public static double ToEx(double value, Rates r) => IsEx ? value : value / PerDiv(r) * (r.ExPerDiv ?? 0);
    /// <summary>A value in this unit, expressed in the other one.</summary>
    public static double Other(double value, Rates r) => value / PerDiv(r) * PerDivOf(OtherCode, r);

    /// <summary>"div", "ex" or "chaos" from a header or query value; null when unknown.</summary>
    public static string? Parse(string? code) => All.FirstOrDefault(u => string.Equals(code, u, StringComparison.OrdinalIgnoreCase));

    /// <summary>Sets the unit for the current async flow until the returned scope is disposed.</summary>
    public static IDisposable Use(string? unit)
    {
        var previous = Code.Value;
        Code.Value = Parse(unit) ?? Div;
        return new Scope(previous);
    }

    private sealed class Scope(string? previous) : IDisposable
    {
        public void Dispose() => Code.Value = previous;
    }
}

/// <summary>The anchors' live rates: Exalted and Chaos per Divine (null when unknown).</summary>
public readonly record struct Rates(double? ExPerDiv, double? ChaosPerDiv);
