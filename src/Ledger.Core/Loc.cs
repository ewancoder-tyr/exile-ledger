using System.Globalization;

namespace Ledger.Core;

/// <summary>
/// Language of the sentences the server writes (advice, reasons, notes, bot replies). English is the default, Russian
/// the option. Item, currency, base and unique names stay in English in both: players search by the English names.
/// </summary>
/// <remarks>
/// The language is <see cref="CultureInfo.CurrentUICulture"/>, which flows with the async call: the API sets it per
/// request from the <c>X-Lang</c> header, the Telegram bot and alert senders per recipient with <see cref="Use"/>.
/// Only the UI culture changes, never <see cref="CultureInfo.CurrentCulture"/>, so number formatting stays as it was.
/// </remarks>
public static class Loc
{
    public const string En = "en";
    public const string Ru = "ru";

    private static readonly CultureInfo RuCulture = CultureInfo.GetCultureInfo("ru-RU");
    private static readonly CultureInfo EnCulture = CultureInfo.GetCultureInfo("en-US");

    /// <summary>
    /// Fixes number and date formatting to en-US for the whole process ("20%", "1,234.5"), whatever the machine's
    /// locale. A container has no LANG and runs in the invariant culture, which writes "20 %". Call once at startup.
    /// </summary>
    public static void PinFormatting()
    {
        CultureInfo.DefaultThreadCurrentCulture = EnCulture;
        CultureInfo.CurrentCulture = EnCulture;
    }

    /// <summary>True when the current sentences are written in Russian.</summary>
    public static bool IsRu => CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == Ru;

    /// <summary>The current language code: "en" or "ru".</summary>
    public static string Current => IsRu ? Ru : En;

    /// <summary>The text in the current language. Both are evaluated; keep them cheap.</summary>
    public static string T(string en, string ru) => IsRu ? ru : en;

    /// <summary>"en" or "ru" from a header, query value, stored setting or Telegram language code; null when unknown.</summary>
    public static string? Parse(string? code) =>
        code is null ? null
        : code.StartsWith(Ru, StringComparison.OrdinalIgnoreCase) ? Ru
        : code.StartsWith(En, StringComparison.OrdinalIgnoreCase) ? En
        : null;

    /// <summary>Sets the language for the current async flow until the returned scope is disposed.</summary>
    public static IDisposable Use(string? lang)
    {
        var previous = CultureInfo.CurrentUICulture;
        CultureInfo.CurrentUICulture = Parse(lang) == Ru ? RuCulture : EnCulture;
        return new Scope(previous);
    }

    /// <summary>
    /// Russian plural form: Plural(n, "лига", "лиги", "лиг") gives 1 лига, 3 лиги, 5 лиг. In English the first form is
    /// used for 1 and the last otherwise, so Plural(n, "league", "leagues", "leagues") works in both.
    /// </summary>
    public static string Plural(long n, string one, string few, string many)
    {
        var a = Math.Abs(n);
        if (!IsRu) return a == 1 ? one : many;
        long m10 = a % 10, m100 = a % 100;
        if (m10 == 1 && m100 != 11) return one;
        if (m10 is >= 2 and <= 4 && m100 is < 12 or > 14) return few;
        return many;
    }

    private sealed class Scope(CultureInfo previous) : IDisposable
    {
        public void Dispose() => CultureInfo.CurrentUICulture = previous;
    }
}
