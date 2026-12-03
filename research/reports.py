"""Research reports 1-3 (docs/research.md): CX semantics, league boundaries, Div:Ex by league age.

Reads the derived tables in Postgres (never production code). Writes research/reports/NN-*.md + PNGs.

    python -m venv research/.venv && research/.venv/bin/pip install -r research/requirements.txt
    research/.venv/bin/python research/reports.py            # uses LEDGER_PG or the dev default
"""
from __future__ import annotations

import os
from datetime import datetime, timezone
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import pandas as pd  # noqa: E402
import psycopg  # noqa: E402

DSN = os.environ.get("LEDGER_PG", "host=localhost port=5433 dbname=ledger user=ledger password=ledger")
OUT = Path(__file__).parent / "reports"
OUT.mkdir(exist_ok=True)
NOW = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def q(sql: str, **params) -> pd.DataFrame:
    with psycopg.connect(DSN) as c:
        return pd.read_sql_query(sql, c, params=params)


def save(fig, name: str) -> str:
    fig.tight_layout()
    fig.savefig(OUT / name, dpi=120)
    plt.close(fig)
    return name


def report1() -> None:
    """CX semantics on the full backfill."""
    raw = q("""SELECT count(*) FILTER (WHERE status='ok') ok, count(*) FILTER (WHERE status='missing') missing,
                      count(*) FILTER (WHERE status='error') error, min(hour) first, max(hour) last,
                      sum(bytes)::bigint raw_bytes, sum(stored_bytes)::bigint zst_bytes FROM raw_hour""").iloc[0]
    sem = q("""
        SELECT count(*) AS rows,
               count(*) FILTER (WHERE vol_item = 0) AS zero_vol,
               count(*) FILTER (WHERE vol_item > 0) AS traded,
               count(*) FILTER (WHERE vol_item > 0 AND lo_item > 0 AND hi_item > 0
                    AND vol_quote::float8 / vol_item BETWEEN lo_quote::float8 / lo_item * 0.999 AND hi_quote::float8 / hi_item * 1.001) AS vwap_in_band,
               count(*) FILTER (WHERE vol_item > 0 AND lo_item > 0 AND hi_item > 0
                    AND lo_quote::float8 / lo_item = hi_quote::float8 / hi_item) AS zero_width,
               count(*) FILTER (WHERE vol_item = 0 AND (stock_item_hi > 0 OR stock_quote_hi > 0)) AS untraded_with_stock,
               count(*) FILTER (WHERE vol_item = 0 AND (lo_item <> 0 OR hi_item <> 0)) AS untraded_with_ratio,
               count(*) FILTER (WHERE stock_item_lo > stock_item_hi OR stock_quote_lo > stock_quote_hi) AS stock_lo_gt_hi
        FROM market_hour m JOIN league l ON l.id = m.league_id WHERE NOT l.private""").iloc[0]
    band = q("""
        SELECT ph.band_rel, ph.vol_ex / NULLIF(ix.value, 0) AS vol_div
        FROM price_hour ph JOIN league l ON l.id = ph.league_id
        JOIN index_hour ix ON ix.league_id = ph.league_id AND ix.hour = ph.hour AND ix.name = 'div_ex'
        WHERE NOT l.private AND random() < 0.05""")
    band["liq"] = pd.cut(band.vol_div, [0, 0.1, 1, 10, 100, float("inf")], labels=["<0.1", "0.1-1", "1-10", "10-100", ">100"])
    by_liq = band.groupby("liq", observed=True).band_rel.describe(percentiles=[0.5, 0.9])[["count", "50%", "90%"]]

    fig, ax = plt.subplots(figsize=(8, 4))
    for label, g in band.groupby("liq", observed=True):
        ax.hist(g.band_rel.clip(upper=2), bins=60, histtype="step", density=True, label=f"{label} Div/h")
    ax.set_xlabel("executed band width / VWAP (dominant pair, clipped at 2)")
    ax.set_ylabel("density")
    ax.legend(title="value traded in the hour")
    img = save(fig, "01-band-width.png")

    pct = lambda a, b: f"{100 * a / b:.2f}%" if b else "n/a"  # noqa: E731
    (OUT / "01-cx-semantics.md").write_text(f"""# Report 1 — CX semantics on the full backfill

Generated {NOW} from `market_hour` / `price_hour` (private leagues excluded).

## Coverage
- Hours stored: {raw.ok}, missing: {raw.missing}, error: {raw.error}; range {raw['first']} .. {raw['last']}.
- Raw size: {raw.raw_bytes / 2**30:.2f} GiB JSON, {raw.zst_bytes / 2**30:.2f} GiB zstd.

## Semantics checks
| Check | Count | Share |
|---|---|---|
| market-hour rows | {sem.rows} | |
| zero-volume rows | {sem.zero_vol} | {pct(sem.zero_vol, sem.rows)} |
| traded rows | {sem.traded} | |
| VWAP (vol ratio) inside the executed band | {sem.vwap_in_band} | {pct(sem.vwap_in_band, sem.traded)} of traded |
| zero-width band (single price) | {sem.zero_width} | {pct(sem.zero_width, sem.traded)} of traded |
| untraded rows with listed stock | {sem.untraded_with_stock} | {pct(sem.untraded_with_stock, sem.zero_vol)} of untraded |
| untraded rows with a non-zero ratio | {sem.untraded_with_ratio} | {pct(sem.untraded_with_ratio, sem.zero_vol)} of untraded |
| rows with lowest_stock > highest_stock | {sem.stock_lo_gt_hi} | {pct(sem.stock_lo_gt_hi, sem.rows)} |

## Band width by liquidity (5% sample of priced item-hours)
{by_liq.to_markdown(floatfmt=".3f")}

![band width]({img})

## Still open
- Publication delay: measure from `raw_hour.fetched_at - (hour + 1h)` once the live tail has run for some days.
- Stock definition (total book vs best level): needs a reading in the in-game UI.
""")


def leagues() -> pd.DataFrame:
    return q("""SELECT id, name, kind, hardcore, coalesce(start_utc, first_hour) AS start, first_hour, last_hour
                FROM league WHERE NOT private AND first_hour IS NOT NULL ORDER BY first_hour""")


def report2() -> None:
    lg = leagues()
    daily = q("""SELECT league_id, date_trunc('day', hour) AS day, name, sum(value) AS v
                 FROM index_hour WHERE name IN ('volume_div', 'markets_active') GROUP BY 1, 2, 3""")
    fig, axes = plt.subplots(2, 1, figsize=(11, 7), sharex=True)
    for (name, ylabel), ax in zip([("volume_div", "traded value per day (Div)"), ("markets_active", "active market-hours per day")], axes):
        for _, l in lg.iterrows():
            d = daily[(daily.league_id == l.id) & (daily.name == name)].sort_values("day")
            if len(d):
                ax.plot(d.day, d.v, lw=1, label=l["name"], ls="--" if l.hardcore else "-")
        ax.set_yscale("log")
        ax.set_ylabel(ylabel)
    axes[0].legend(fontsize=7, ncol=3)
    img = save(fig, "02-league-activity.png")
    lg["days"] = (lg.last_hour - lg.first_hour).dt.total_seconds() / 86400
    (OUT / "02-league-boundaries.md").write_text(f"""# Report 2 — League boundaries from the data

Generated {NOW}. First/last hour = first/last hour with traded volume (`league` table).
`kind` is derived from the name (standard/challenge); set `event` by hand where it applies.

{lg[['name', 'kind', 'hardcore', 'first_hour', 'last_hour', 'days']].to_markdown(index=False, floatfmt=".1f")}

![activity]({img})
""")


def report3() -> None:
    lg = leagues()
    s = q("SELECT league_id, hour, value FROM index_hour WHERE name = 'div_ex' ORDER BY league_id, hour")
    lines = []
    fig, axes = plt.subplots(1, 2, figsize=(13, 5), sharey=True)
    for ax, hc in zip(axes, [False, True]):
        sub = lg[(lg.hardcore == hc) & (lg.kind.isin(["challenge", "event"]))]
        curves = {}
        for _, l in sub.iterrows():
            d = s[s.league_id == l.id].copy()
            d = d[d.hour >= l.start]
            d["age_d"] = (d.hour - l.start).dt.total_seconds() / 86400
            d["sm"] = d.value.rolling(24, min_periods=1).median()
            curves[l["name"]] = d.set_index("age_d").sm
            ax.plot(d.age_d, d.sm, lw=1.2, label=l["name"])
            for day in (1, 3, 7, 14, 30, 60, 90):
                v = d[d.age_d <= day].sm
                lines.append((l["name"], hc, day, float(v.iloc[-1]) if len(v) and d.age_d.max() >= day else None))
        if curves:
            grid = pd.DataFrame({k: v.groupby((v.index * 4).round() / 4).last() for k, v in curves.items()}).sort_index().ffill(limit=8)
            ax.fill_between(grid.index, grid.min(axis=1), grid.max(axis=1), alpha=0.12, color="grey", label="min–max")
            ax.plot(grid.index, grid.median(axis=1), color="black", lw=2, label="median")
        ax.set_title("Hardcore" if hc else "Softcore")
        ax.set_xlabel("league age (days)")
        ax.set_yscale("log")
        ax.legend(fontsize=7)
    axes[0].set_ylabel("Exalted per Divine (24h rolling median)")
    img = save(fig, "03-div-ex-by-age.png")
    t = pd.DataFrame(lines, columns=["league", "hardcore", "day", "div_ex"]).pivot_table(index=["hardcore", "league"], columns="day", values="div_ex")
    (OUT / "03-div-ex-by-league-age.md").write_text(f"""# Report 3 — Div:Ex by league age

Generated {NOW}. Challenge/event leagues only; age from `coalesce(start_utc, first_hour)`.
This envelope (not a fitted formula) is the prior for 1.0. Few leagues: read ranges, not significance.

## Div:Ex at day N (24h rolling median)
{t.to_markdown(floatfmt=".0f")}

![div ex]({img})
""")


if __name__ == "__main__":
    report1()
    report2()
    report3()
    print(f"wrote reports to {OUT}")
