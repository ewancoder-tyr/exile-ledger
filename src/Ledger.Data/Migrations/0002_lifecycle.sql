-- Item lifecycle by league age (see Ledger.Core.Analytics.Lifecycle). Rebuilt by the derive job.

-- Per league: the item's typical price in each phase.
CREATE TABLE lifecycle_value (
    league_id    integer          NOT NULL,
    item_id      integer          NOT NULL,
    phase        smallint         NOT NULL,
    price_div    double precision NOT NULL,
    price_ex     double precision NOT NULL,
    vol_div      double precision NOT NULL,
    hours_traded integer          NOT NULL,
    PRIMARY KEY (league_id, item_id, phase)
);

-- Across past leagues (softcore and hardcore separately): level per phase, index 100 = item's own league median.
CREATE TABLE lifecycle_agg (
    hardcore   boolean          NOT NULL,
    item_id    integer          NOT NULL,
    phase      smallint         NOT NULL,
    median_idx double precision NOT NULL,
    lo_idx     double precision NOT NULL,
    hi_idx     double precision NOT NULL,
    median_div double precision NOT NULL,
    median_ex  double precision NOT NULL,
    n          smallint         NOT NULL,
    PRIMARY KEY (hardcore, item_id, phase)
);

-- Across past leagues: return (in Div, and Ex) of holding from one phase to a later one.
CREATE TABLE lifecycle_move (
    hardcore   boolean          NOT NULL,
    item_id    integer          NOT NULL,
    from_phase smallint         NOT NULL,
    to_phase   smallint         NOT NULL,
    median_div double precision NOT NULL,
    lo_div     double precision NOT NULL,
    hi_div     double precision NOT NULL,
    median_ex  double precision NOT NULL,
    n          smallint         NOT NULL,
    agree      real             NOT NULL,   -- share of leagues whose move has the median's sign
    PRIMARY KEY (hardcore, item_id, from_phase, to_phase)
);
