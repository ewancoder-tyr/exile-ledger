-- Cross-league backtest (Ledger.Core.Analytics.Backtest): each past league predicted from the others and checked.
-- kind: 'currency' (exchange items, item_id = item.id) or 'unique' (poe2scout asking prices, item_id = scout_unique.scout_id).
-- mode: 'loo' (all other leagues) or 'forward' (only leagues that started earlier).
CREATE TABLE backtest_prediction (
    kind text NOT NULL, mode text NOT NULL, league_id integer NOT NULL REFERENCES league (id), item_id integer NOT NULL,
    from_phase smallint NOT NULL, to_phase smallint NOT NULL,
    predicted double precision NOT NULL, lo double precision NOT NULL, hi double precision NOT NULL,
    n smallint NOT NULL, agree real NOT NULL, actual double precision NOT NULL,
    PRIMARY KEY (kind, mode, league_id, item_id, from_phase, to_phase)
);
CREATE INDEX backtest_prediction_item ON backtest_prediction (kind, item_id);

CREATE TABLE backtest_pick (
    mode text NOT NULL, league_id integer NOT NULL REFERENCES league (id), item_id integer NOT NULL,
    from_phase smallint NOT NULL, to_phase smallint NOT NULL, list text NOT NULL, side text NOT NULL,
    expected double precision NOT NULL, actual double precision NOT NULL, gain double precision NOT NULL,
    PRIMARY KEY (mode, league_id, item_id, from_phase, to_phase, list)
);

CREATE TABLE backtest_hold (
    mode text NOT NULL, league_id integer NOT NULL REFERENCES league (id), from_phase smallint NOT NULL, to_phase smallint NOT NULL,
    item_id integer NOT NULL, vs_div double precision NOT NULL, net double precision NOT NULL,
    PRIMARY KEY (mode, league_id, from_phase, to_phase)
);

-- One row per (kind, mode, span); from_phase = to_phase = -1 is all spans together. stats = BacktestStats as JSON.
CREATE TABLE backtest_summary (
    kind text NOT NULL, mode text NOT NULL, from_phase smallint NOT NULL, to_phase smallint NOT NULL,
    stats jsonb NOT NULL, computed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (kind, mode, from_phase, to_phase)
);
