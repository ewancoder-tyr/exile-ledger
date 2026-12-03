-- Player profile, holdings, game data, unique-item snapshots, league end dates and data-quality flags.
-- See docs/proposals.md.

-- Known (announced) end of a league, entered by hand: advice never looks past it.
ALTER TABLE league ADD COLUMN IF NOT EXISTS end_utc timestamptz;

-- Static game data (community export of the game's data files, see data-sources.md §4): real names, classes,
-- drop levels. item.name/category are filled from it; the CX folder name stays in tags.cx_category.
ALTER TABLE item ADD COLUMN IF NOT EXISTS item_class text;
ALTER TABLE item ADD COLUMN IF NOT EXISTS drop_level integer;

CREATE TABLE IF NOT EXISTS game_base (
    path        text PRIMARY KEY,
    name        text    NOT NULL,
    item_class  text    NOT NULL,
    drop_level  integer NOT NULL,
    tags        text[]  NOT NULL,
    loaded_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS game_base_name ON game_base (name);

-- Data-quality flags: a phase value resting on too few traded hours or an isolated spike is "suspect" and left out
-- of moves; moves record how many leagues were dropped that way.
ALTER TABLE lifecycle_value ADD COLUMN IF NOT EXISTS suspect text;
ALTER TABLE lifecycle_move ADD COLUMN IF NOT EXISTS excluded smallint NOT NULL DEFAULT 0;

-- The single player profile (JSON document validated by the API).
CREATE TABLE IF NOT EXISTS profile (
    id         smallint PRIMARY KEY CHECK (id = 1),
    doc        jsonb       NOT NULL,
    updated_at timestamptz NOT NULL
);

-- What the player holds right now (one league at a time: the profile's league). Entered by hand.
CREATE TABLE IF NOT EXISTS holding (
    item_id    integer PRIMARY KEY REFERENCES item (id),
    qty        double precision NOT NULL CHECK (qty >= 0),
    updated_at timestamptz NOT NULL
);

-- poe.ninja stash-item overviews (uniques, tablets): hourly snapshots, kept as history because poe.ninja has no
-- history endpoint. primary_value is in the overview's primary currency (Divine for PoE2 so far).
CREATE TABLE IF NOT EXISTS ninja_item_snapshot (
    ts             timestamptz NOT NULL,
    league         text        NOT NULL,
    type           text        NOT NULL,
    item_key       text        NOT NULL,   -- poe.ninja itemId, plus variant/corruption when present
    name           text        NOT NULL,
    base_type      text,
    category       text,
    primary_value  double precision,
    primary_ccy    text,
    listing_count  integer,
    level_required integer,
    icon           text,
    raw            jsonb       NOT NULL,
    PRIMARY KEY (league, type, item_key, ts)
);
CREATE INDEX IF NOT EXISTS ninja_item_snapshot_ts ON ninja_item_snapshot (ts);
