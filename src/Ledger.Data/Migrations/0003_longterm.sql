-- Long-horizon behaviour of items in permanent leagues (Standard, Hardcore). See Ledger.Core.Analytics.LongTerm.
-- segment: 'all' = from the league's start; 'permanent' = from the first challenge league start after it
-- (before that, EA Standard was itself the fresh main economy).

CREATE TABLE longterm_item (
    league_id     integer NOT NULL,
    segment       text    NOT NULL,
    item_id       integer NOT NULL,
    first_day     timestamptz NOT NULL,
    last_day      timestamptz NOT NULL,
    days_traded   integer NOT NULL,
    cagr_div      double precision,
    cagr_ex       double precision,
    ann_vol       double precision,
    max_drawdown  double precision,
    med_vol_div_day double precision,
    last_div      double precision,
    last_ex       double precision,
    PRIMARY KEY (league_id, segment, item_id)
);

CREATE TABLE longterm_hold (
    league_id   integer NOT NULL,
    segment     text    NOT NULL,
    item_id     integer NOT NULL,
    horizon_d   integer NOT NULL,
    windows     integer NOT NULL,
    n_eff       double precision NOT NULL,
    med_div     double precision NOT NULL,
    p10_div     double precision NOT NULL,
    p90_div     double precision NOT NULL,
    hit_div     double precision NOT NULL,
    med_ex      double precision,
    hit_ex      double precision,
    med_chaos   double precision,
    PRIMARY KEY (league_id, segment, item_id, horizon_d)
);

CREATE TABLE longterm_event (
    league_id integer NOT NULL,
    segment   text    NOT NULL,
    item_id   integer NOT NULL,
    kind      text    NOT NULL CHECK (kind IN ('league_start', 'league_end')),
    events    integer NOT NULL,
    med_div   double precision NOT NULL,
    lo_div    double precision NOT NULL,
    hi_div    double precision NOT NULL,
    agree     double precision NOT NULL,
    PRIMARY KEY (league_id, segment, item_id, kind)
);
