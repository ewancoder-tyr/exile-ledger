using System.Runtime.CompilerServices;
using Ledger.Core;

namespace Ledger.Tests;

/// <summary>Formats numbers as the app does (Loc.PinFormatting), so tests pass on any machine locale, CI's included.</summary>
internal static class Formatting
{
    [ModuleInitializer]
    internal static void Pin() => Loc.PinFormatting();
}
