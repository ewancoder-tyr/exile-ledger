-- Source tables -------------------------------------------------------------

CREATE TABLE league (
    id            serial PRIMARY KEY,
    realm         text        NOT NULL,
    name          text        NOT NULL,
    hardcore      boolean     NOT NULL,
    private       boolean     NOT NULL,
    kind          text        NOT NULL CHECK (kind IN ('challenge', 'event', 'standard', 'ea', 'private')),
    first_seen    timestamptz NOT NULL,           -- first hour the name appears at all
    first_hour    timestamptz,                    -- first hour with volume
    last_hour     timestamptz,                    -- last hour with volume
    start_utc     timestamptz,                    -- manual override of the league start
    start_source  text        NOT NULL DEFAULT 'derived' CHECK (start_source IN ('derived', 'manual')),
    notes         text,
    UNIQUE (realm, name)
);

CREATE TABLE item (
    id              serial PRIMARY KEY,
    path            text        NOT NULL UNIQUE,
    name            text,
    category        text        NOT NULL,
    first_seen_hour timestamptz NOT NULL,
    mapped          boolean     NOT NULL DEFAULT false,
    ninja_id        text,
    image_url       text,
    tags            jsonb       NOT NULL DEFAULT '{}'
);

CREATE TABLE raw_hour (
    realm        text        NOT NULL,
    hour         timestamptz NOT NULL,
    status       text        NOT NULL CHECK (status IN ('ok', 'missing', 'error')),
    fetched_at   timestamptz NOT NULL,
    http_status  integer,
    sha256       bytea,
    bytes        integer,       -- uncompressed response size
    stored_bytes integer,       -- zstd file size
    file_path    text,
    attempts     integer     NOT NULL DEFAULT 1,
    error        text,
    normalized_at timestamptz,
    market_count integer,
    PRIMARY KEY (realm, hour)
);

CREATE TABLE market_hour (
    hour           timestamptz NOT NULL,
    league_id      integer     NOT NULL REFERENCES league (id),
    item_id        integer     NOT NULL REFERENCES item (id),
    quote_id       integer     NOT NULL REFERENCES item (id),
    vol_item       bigint      NOT NULL,
    vol_quote      bigint      NOT NULL,
    stock_item_lo  bigint      NOT NULL,
    stock_item_hi  bigint      NOT NULL,
    stock_quote_lo bigint      NOT NULL,
    stock_quote_hi bigint      NOT NULL,
    lo_item        bigint      NOT NULL,
    lo_quote       bigint      NOT NULL,
    hi_item        bigint      NOT NULL,
    hi_quote       bigint      NOT NULL,
    PRIMARY KEY (league_id, item_id, quote_id, hour)
);
CREATE INDEX market_hour_hour_brin ON market_hour USING brin (hour);

CREATE TABLE ninja_snapshot (
    ts                  timestamptz NOT NULL,
    league              text        NOT NULL,
    type                text        NOT NULL,
    item                text        NOT NULL,
    primary_value       double precision,
    volume              double precision,
    max_volume_currency text,
    max_volume_rate     double precision,
    raw                 jsonb       NOT NULL,
    PRIMARY KEY (league, type, item, ts)
);

CREATE TABLE event (
    id                 serial PRIMARY KEY,
    ts                 timestamptz NOT NULL,
    league_id          integer REFERENCES league (id),
    kind               text NOT NULL CHECK (kind IN ('patch', 'hotfix', 'exploit', 'announcement', 'meta', 'other')),
    title              text NOT NULL,
    url                text,
    summary            text,
    affected_items     jsonb NOT NULL DEFAULT '[]',
    expected_direction jsonb NOT NULL DEFAULT '{}',
    confidence         real,
    source_reliability real
);

-- Derived tables (rebuildable from market_hour) --------------------------------

-- Hourly price per item in the three numeraires, from direct pairs against the anchors.
CREATE TABLE price_hour (
    league_id   integer          NOT NULL,
    item_id     integer          NOT NULL,
    hour        timestamptz      NOT NULL,
    price_ex    double precision NOT NULL,
    price_div   double precision NOT NULL,
    price_chaos double precision NOT NULL,
    vol_item    bigint           NOT NULL,
    vol_ex      double precision NOT NULL,   -- traded value in Ex
    via_id      integer          NOT NULL,   -- dominant quote (by value)
    n_pairs     smallint         NOT NULL,
    band_rel    real             NOT NULL,   -- (hi - lo) / vwap on the dominant pair
    stock_item  bigint           NOT NULL,   -- max listed stock of the item over its anchor pairs
    confidence  real             NOT NULL,
    PRIMARY KEY (league_id, item_id, hour)
);

CREATE TABLE candle (
    league_id  integer          NOT NULL,
    item_id    integer          NOT NULL,
    interval   text             NOT NULL CHECK (interval IN ('4h', '1d')),
    ts         timestamptz      NOT NULL,
    o_ex double precision NOT NULL, h_ex double precision NOT NULL, l_ex double precision NOT NULL, c_ex double precision NOT NULL,
    o_div double precision NOT NULL, h_div double precision NOT NULL, l_div double precision NOT NULL, c_div double precision NOT NULL,
    o_chaos double precision NOT NULL, h_chaos double precision NOT NULL, l_chaos double precision NOT NULL, c_chaos double precision NOT NULL,
    vol_item   bigint           NOT NULL,
    vol_ex     double precision NOT NULL,
    stock_item bigint           NOT NULL,
    PRIMARY KEY (league_id, item_id, interval, ts)
);

-- One row per item per hour in which it traded (as-of join for anything in between).
CREATE TABLE item_stat (
    league_id     integer          NOT NULL,
    item_id       integer          NOT NULL,
    hour          timestamptz      NOT NULL,
    price_div     double precision NOT NULL,   -- smoothed (volume-weighted rolling median)
    price_ex      double precision NOT NULL,
    chg_1h        double precision,
    chg_24h       double precision,
    chg_7d        double precision,
    vol_24h_item  bigint           NOT NULL,
    vol_24h_ex    double precision NOT NULL,
    hours_traded_24h smallint      NOT NULL,
    stock_item    bigint           NOT NULL,
    stock_chg_24h double precision,
    z_value       double precision,
    rsi_14        double precision,
    ma_24h_div    double precision,
    ma_7d_div     double precision,
    confidence    real             NOT NULL,
    PRIMARY KEY (league_id, item_id, hour)
);

-- Latest item_stat row per league and item, plus a 7-day sparkline. Rebuilt by the derive job.
CREATE TABLE item_latest (
    league_id  integer NOT NULL,
    item_id    integer NOT NULL,
    hour       timestamptz NOT NULL,
    stat       jsonb   NOT NULL,
    spark_div  double precision[] NOT NULL,
    PRIMARY KEY (league_id, item_id)
);

CREATE TABLE index_hour (
    league_id integer          NOT NULL,
    name      text             NOT NULL,
    hour      timestamptz      NOT NULL,
    value     double precision NOT NULL,
    PRIMARY KEY (league_id, name, hour)
);

-- Envelope of past leagues by league age, per target league (only leagues that started earlier).
CREATE TABLE league_curve (
    target_league_id integer          NOT NULL,
    series           text             NOT NULL,
    age_h            integer          NOT NULL,
    median           double precision NOT NULL,
    lo               double precision NOT NULL,
    hi               double precision NOT NULL,
    n                smallint         NOT NULL,
    PRIMARY KEY (target_league_id, series, age_h)
);

CREATE TABLE derive_state (
    league_id    integer PRIMARY KEY,
    derived_to   timestamptz NOT NULL,
    derived_at   timestamptz NOT NULL
);
