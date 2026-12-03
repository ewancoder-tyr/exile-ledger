-- Every background source records its runs here, so a restart knows what is due and the dashboard can show freshness.
CREATE TABLE sync_state (
    source        text PRIMARY KEY,
    last_attempt  timestamptz,
    last_success  timestamptz,
    last_error_at timestamptz,
    last_error    text,
    detail        text
);

-- When each poe2scout item history was last fetched, per league: the next fetch asks only for the days since then,
-- and a league that ended is fetched once more afterwards so its last days are not lost.
CREATE TABLE scout_item_sync (
    league_id  integer NOT NULL REFERENCES league (id),
    scout_id   integer NOT NULL,
    fetched_at timestamptz NOT NULL,
    day_count  integer NOT NULL,
    PRIMARY KEY (league_id, scout_id)
);
