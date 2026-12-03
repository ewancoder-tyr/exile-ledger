-- Overview movers read every item of a league over a time range.
CREATE INDEX IF NOT EXISTS price_hour_league_hour ON price_hour (league_id, hour);
