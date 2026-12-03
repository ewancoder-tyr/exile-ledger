-- Past-league unique-item prices from poe2scout (supplementary: they are the cheapest asking price on the trade site
-- twice a day, not sales). Daily rows per league and item, and the lifecycle moves derived from them.
CREATE TABLE scout_unique (
    scout_id   integer PRIMARY KEY,           -- poe2scout's ItemId, stable across leagues
    name       text NOT NULL,
    base_type  text NOT NULL,
    category   text NOT NULL,
    icon       text,
    loaded_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE scout_unique_day (
    league_id  integer NOT NULL REFERENCES league (id),
    scout_id   integer NOT NULL REFERENCES scout_unique (scout_id),
    day        date NOT NULL,
    avg_ex     double precision NOT NULL,
    low_ex     double precision NOT NULL,
    listings   integer NOT NULL,              -- sum of listing counts that day (not trades)
    avg_div    double precision,              -- avg_ex converted with our own Div:Ex for that day
    PRIMARY KEY (league_id, scout_id, day)
);

CREATE TABLE unique_lifecycle_move (
    hardcore   boolean NOT NULL,
    scout_id   integer NOT NULL REFERENCES scout_unique (scout_id),
    from_phase smallint NOT NULL,
    to_phase   smallint NOT NULL,
    median_div double precision NOT NULL,
    lo_div     double precision NOT NULL,
    hi_div     double precision NOT NULL,
    median_ex  double precision NOT NULL,
    n          smallint NOT NULL,
    agree      real NOT NULL,
    excluded   smallint NOT NULL DEFAULT 0,
    PRIMARY KEY (hardcore, scout_id, from_phase, to_phase)
);
