-- Every advice pick, recorded hourly, so the hit rate can be measured later (proposals.md §6, analytics.md §1).
-- No look-ahead: a pick made at `hour` may only be scored with prices from after hour + 1h.
CREATE TABLE IF NOT EXISTS advice_log (
    hour        timestamptz      NOT NULL,   -- newest derived hour the pick was made from
    league_id   integer          NOT NULL,
    item_id     integer          NOT NULL,
    side        text             NOT NULL CHECK (side IN ('buy', 'sell', 'currency_buy', 'currency_sell')),
    score       double precision NOT NULL,
    expected    double precision NOT NULL,   -- prior median move to the horizon
    horizon     text             NOT NULL,
    age_days    double precision NOT NULL,
    price_div   double precision,
    factors     jsonb            NOT NULL,
    PRIMARY KEY (league_id, hour, item_id, side)
);
