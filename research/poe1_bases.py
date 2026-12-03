"""Report 4: how PoE1 crafting bases hold value over a league (prior for PoE2 bases, which have no price feed).

Source: poe.ninja's PoE1 economy data dumps (https://poe.ninja/poe1/data, CC BY-SA 3.0): one row per item per day, values
in Chaos. Plain (non-influenced) BaseType rows only, since PoE2 bases have no influence. Item level and item class come
from poe.ninja's documented PoE1 BaseType overview (ids are stable); unmapped ids keep their class by name.

Prices are converted to Divines with the same day's Divine price, then grouped by lifecycle phase (the same phases as
Ledger.Core.Lifecycle). For each league and group, the move from phase A to phase B is the median over items of the
item's own move; across leagues we keep median, worst, best, league count and agreement (share of leagues on the
median's side), the same shape as lifecycle_move.

    research/.venv/bin/python research/poe1_bases.py <dir with League.zip files> <overview json> [<overview json> ...]

Writes research/reports/04-poe1-bases.md, 04-poe1-bases.png and 04-poe1-bases.json, and regenerates
src/Ledger.Core/Analytics/BaseLifecycleData.cs (all item levels per class), which the Decide verdicts for bases read.
"""
from __future__ import annotations

import csv
import io
import json
import math
import statistics as st
import sys
import zipfile
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

OUT = Path(__file__).parent / "reports"
EDGES = [0, 3, 7, 14, 30, 60, 120, 10_000]
LABELS = ["day 0–3", "day 3–7", "day 7–14", "day 14–30", "day 30–60", "day 60–120", "day 120+"]
MIN_ITEMS = 5          # items per league and group for a league move
MIN_CHAOS = 3.0        # an item counts only if worth this much at the start phase (below it prices are quantised noise)

# PoE1 item type -> the PoE2 item class names used in NonUniqueData. Weapons are grouped by hands.
CLASS = {
    "Ring": "Rings", "Amulet": "Amulets", "Belt": "Belts", "Body Armour": "Body Armours", "Boots": "Boots", "Gloves": "Gloves",
    "Helmet": "Helmets", "Shield": "Shields", "Quiver": "Quivers", "Jewel": "Jewels", "Wand": "Wands", "Bow": "Bows",
    "Staff": "Staves", "Dagger": "One-hand weapons", "Claw": "One-hand weapons", "One Handed Mace": "One-hand weapons",
    "One Handed Sword": "One-hand weapons", "One Handed Axe": "One-hand weapons", "Two Handed Axe": "Two-hand weapons",
    "Two Handed Sword": "Two-hand weapons", "Two Handed Mace": "Two-hand weapons",
}


def phase(age: int) -> int:
    return next(i for i in range(len(LABELS)) if age < EDGES[i + 1])


def load_overview(paths: list[str]) -> tuple[dict[int, tuple[int, str]], dict[str, str]]:
    by_id: dict[int, tuple[int, str]] = {}
    by_name: dict[str, str] = {}
    for p in paths:
        for line in json.load(open(p))["lines"]:
            t = line.get("itemType")
            if t:
                by_id[line["id"]] = (line.get("levelRequired") or 0, t)
                by_name[line["name"]] = t
    return by_id, by_name


def band(ilvl: int | None) -> str:
    return "ilvl 86" if ilvl == 86 else "ilvl 82–85" if ilvl else "ilvl ?"


def read_league(zpath: Path, by_id, by_name):
    """(league, {(id, group, band): {phase: [div prices]}})"""
    league = zpath.stem
    with zipfile.ZipFile(zpath) as z:
        div: dict[str, float] = {}
        with z.open(f"{league}.currency.csv") as f:
            for r in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8"), delimiter=";"):
                if r["Get"] == "Divine Orb" and r["Pay"] == "Chaos Orb" and r["Confidence"] != "Low":
                    div[r["Date"]] = float(r["Value"])
        start = min(date.fromisoformat(d) for d in div)
        prices: dict[tuple, dict[int, list[float]]] = defaultdict(lambda: defaultdict(list))
        with z.open(f"{league}.items.csv") as f:
            for r in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8"), delimiter=";"):
                if r["Type"] != "BaseType" or r["Variant"] or r["Confidence"] == "Low":
                    continue
                d = div.get(r["Date"])
                if not d:
                    continue
                iid = int(r["Id"])
                ilvl, t = by_id.get(iid, (None, by_name.get(r["Name"])))
                group = CLASS.get(t or "")
                if not group:
                    continue
                age = (date.fromisoformat(r["Date"]) - start).days
                prices[(iid, group, band(ilvl))][phase(age)].append((float(r["Value"]), float(r["Value"]) / d))
    return league, start, prices


def league_moves(prices, unit: int = 1) -> dict[tuple[str, str, int, int], float]:
    """Per (group, band, from, to): median over items of log(price_to / price_from), in Divines (unit 1) or Chaos (unit 0)."""
    acc: dict[tuple, list[float]] = defaultdict(list)
    for (iid, group, b), ph in prices.items():
        med = {p: (st.median(c for c, _ in v), st.median(x for _, x in v)) for p, v in ph.items() if v}
        for f, (chaos_f, div_f) in med.items():
            if chaos_f < MIN_CHAOS or div_f <= 0:
                continue
            for t, (chaos_t, div_t) in med.items():
                if t > f and div_t > 0:
                    lm = math.log(div_t / div_f) if unit == 1 else math.log(chaos_t / chaos_f)
                    for g, bb in ((group, b), (group, "all"), ("All bases", b), ("All bases", "all")):
                        acc[(g, bb, f, t)].append(lm)
    return {k: st.median(v) for k, v in acc.items() if len(v) >= MIN_ITEMS}


def main() -> None:
    zdir, overviews = Path(sys.argv[1]), sys.argv[2:]
    by_id, by_name = load_overview(overviews)
    per_league: dict[str, dict[str, dict]] = {"chaos": {}, "div": {}}
    starts = {}
    for z in sorted(zdir.glob("*.zip")):
        league, start, prices = read_league(z, by_id, by_name)
        starts[league] = start.isoformat()
        per_league["chaos"][league] = league_moves(prices, 0)
        per_league["div"][league] = league_moves(prices, 1)
        print(league, start, len(prices), "series", file=sys.stderr)

    rows = []
    for unit, leagues in per_league.items():
        for k in sorted({k for m in leagues.values() for k in m}):
            xs = [m[k] for m in leagues.values() if k in m]
            if len(xs) < 2:
                continue
            med = st.median(xs)
            agree = sum(1 for x in xs if (x > 0) == (med > 0)) / len(xs) if med != 0 else 0
            g, b, f, t = k
            rows.append(dict(unit=unit, group=g, band=b, from_phase=f, to_phase=t, median=math.exp(med) - 1,
                             lo=math.exp(min(xs)) - 1, hi=math.exp(max(xs)) - 1, n=len(xs), agree=agree))

    OUT.mkdir(exist_ok=True)
    (OUT / "04-poe1-bases.json").write_text(json.dumps(dict(
        generated=datetime.now(timezone.utc).strftime("%Y-%m-%d"), source="poe.ninja PoE1 economy data dumps (CC BY-SA 3.0)",
        leagues=starts, min_chaos=MIN_CHAOS, min_items=MIN_ITEMS, phases=LABELS, moves=rows), indent=1))

    # Chart: index (100 at day 3–7) for each class, all item levels, in Chaos and in Divines.
    fig, axes = plt.subplots(1, 2, figsize=(14, 5.5), sharey=True)
    for ax, unit in zip(axes, ("chaos", "div")):
        sel = [r for r in rows if r["unit"] == unit and r["band"] == "all" and r["from_phase"] == 1]
        for g in sorted({r["group"] for r in sel}):
            pts = sorted([(1, 100.0)] + [(r["to_phase"], 100 * (1 + r["median"])) for r in sel if r["group"] == g])
            ax.plot([LABELS[p] for p, _ in pts], [v for _, v in pts], lw=3 if g == "All bases" else 1.1, label=g)
        ax.axhline(100, color="grey", lw=0.6)
        ax.set_title(f"in {'Chaos (what bases are priced in)' if unit == 'chaos' else 'Divines'}")
        ax.tick_params(axis="x", labelsize=7)
    axes[0].set_ylabel("price, 100 = day 3–7 (median of leagues)")
    axes[1].legend(fontsize=7, ncol=2)
    fig.suptitle("PoE1 plain crafting bases (ilvl 82–86) by league age")
    fig.tight_layout()
    fig.savefig(OUT / "04-poe1-bases.png", dpi=120)
    plt.close(fig)

    def table(f: int, b: str, unit: str = "chaos") -> str:
        sel = [r for r in rows if r["from_phase"] == f and r["band"] == b and r["unit"] == unit]
        tos = sorted({r["to_phase"] for r in sel})
        head = "| class | " + " | ".join(LABELS[t] for t in tos) + " |\n|---|" + "---|" * len(tos) + "\n"
        body = ""
        for g in sorted({r["group"] for r in sel}, key=lambda x: (x != "All bases", x)):
            cells = []
            for t in tos:
                r = next((r for r in sel if r["group"] == g and r["to_phase"] == t), None)
                cells.append(f"{r['median']:+.0%} ({r['lo']:+.0%}..{r['hi']:+.0%}, {r['n']}L, {r['agree']:.0%})" if r else "")
            body += f"| {g} | " + " | ".join(cells) + " |\n"
        return head + body

    md = f"""# Report 4: PoE1 crafting bases by league age (prior for PoE2 bases)

Generated {datetime.now(timezone.utc).strftime('%Y-%m-%d')} by `research/poe1_bases.py` from poe.ninja's PoE1 economy data
dumps (CC BY-SA 3.0), leagues: {', '.join(f'{k} ({v})' for k, v in starts.items())}.

PoE2 has no price feed for bases, so this is the only measured evidence of how a crafting base holds value over a league.
It is PoE1: a mature game with influence, fracturing and a different crafting system. Read the direction and rough size,
not the decimals. Plain (non-influenced) ilvl 82–86 bases worth at least {MIN_CHAOS:.0f} Chaos at the start phase; each
cell is the median over leagues of the median item move, with worst..best league, league count and agreement.

**Finding.** In Chaos, the everyday currency they are priced in, bases hold or gain value over the league in every league:
flat to slightly up in the first two weeks, then up through day 30–120. In Divines the picture is mixed, because the
Divine's own Chaos price swings (it roughly triples in the first days of a league). So a base is priced like everyday
goods: what it does against Divines depends on what the everyday currency does against Divines.

**How the app uses it** (`Ledger.Core.Analytics.BaseLifecycle`): two estimates of a PoE2 base's move in Divines, and a
direction only when both agree.
1. PoE1 directly: the class's move in Divines.
2. Through the everyday currency: PoE2 bases are priced in Exalted Orbs, so (1 + the class's PoE1 move in Chaos) ×
   (1 + PoE2's measured Exalted-in-Divines move from `lifecycle_move`) − 1.
Early in a league both say bases lose value in Divines (PoE1 about −38% from day 0–3 to day 7–14, the Exalted route
about −50%). Later they disagree (PoE1's Divine falls back against Chaos, PoE2's Exalted keeps falling against Divines),
so the app reports no clear edge there.

![bases](04-poe1-bases.png)

## In Chaos, from day 3–7 (when most players could first sell a base), all item levels

{table(1, 'all')}
## In Chaos, from day 0–3

{table(0, 'all')}
## In Chaos, from day 7–14

{table(2, 'all')}
## In Divines, from day 3–7 (for comparison)

{table(1, 'all', 'div')}
## In Chaos, from day 3–7, item level 86 only

{table(1, 'ilvl 86')}
"""
    (OUT / "04-poe1-bases.md").write_text(md)
    write_cs(rows, starts)
    print("wrote", OUT / "04-poe1-bases.md", file=sys.stderr)


def write_cs(rows: list[dict], starts: dict[str, str]) -> None:
    cs = Path(__file__).parent.parent / "src/Ledger.Core/Analytics/BaseLifecycleData.cs"
    lines = [f'        new({"true" if r["unit"] == "chaos" else "false"}, "{r["group"]}", {r["from_phase"]}, {r["to_phase"]}, {r["median"]:.4f}, '
             f'{r["lo"]:.4f}, {r["hi"]:.4f}, {r["n"]}, {r["agree"]:.3f}),'
             for r in rows if r["band"] == "all"]
    cs.write_text(f"""// <auto-generated> by research/poe1_bases.py from poe.ninja's PoE1 economy data dumps (CC BY-SA 3.0,
// https://poe.ninja/poe1/data). Leagues: {', '.join(starts)}. Do not edit by hand: rerun the script. </auto-generated>
namespace Ledger.Core.Analytics;

internal static class BaseLifecycleData
{{
    public static readonly BaseMove[] Moves =
    [
{chr(10).join(lines)}
    ];
}}
""")
    print("wrote", cs, file=sys.stderr)


if __name__ == "__main__":
    main()
