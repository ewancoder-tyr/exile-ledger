-- The Chaos view (Unit.cs): everything measured against holding Divines or Exalted is now also measured against holding Chaos.
-- Chaos prices of past phases and the moves between them are filled by the next lifecycle rebuild (the derive worker does it
-- by itself when it sees them missing); the 'chaos' rows of the backtest and long-term tables likewise.
ALTER TABLE lifecycle_value ADD COLUMN price_chaos double precision NOT NULL DEFAULT 0;
ALTER TABLE lifecycle_agg ADD COLUMN median_chaos double precision NOT NULL DEFAULT 0;
ALTER TABLE lifecycle_move ADD COLUMN median_chaos double precision NOT NULL DEFAULT 0,
                           ADD COLUMN lo_chaos double precision NOT NULL DEFAULT 0,
                           ADD COLUMN hi_chaos double precision NOT NULL DEFAULT 0,
                           ADD COLUMN agree_chaos real NOT NULL DEFAULT 0;
ALTER TABLE unique_lifecycle_move ADD COLUMN median_chaos double precision NOT NULL DEFAULT 0,
                                  ADD COLUMN lo_chaos double precision NOT NULL DEFAULT 0,
                                  ADD COLUMN hi_chaos double precision NOT NULL DEFAULT 0,
                                  ADD COLUMN agree_chaos real NOT NULL DEFAULT 0;
-- Unique day prices in Chaos, converted with our own daily Chaos per Divine (like avg_div).
ALTER TABLE scout_unique_day ADD COLUMN avg_chaos double precision;
-- The latest z and RSI measured in Chaos ({"z":..,"rsi":..}); null until derived.
ALTER TABLE item_latest ADD COLUMN signals_chaos jsonb;

ALTER TABLE backtest_prediction DROP CONSTRAINT backtest_prediction_unit_check, ADD CONSTRAINT backtest_prediction_unit_check CHECK (unit IN ('div', 'ex', 'chaos'));
ALTER TABLE backtest_pick DROP CONSTRAINT backtest_pick_unit_check, ADD CONSTRAINT backtest_pick_unit_check CHECK (unit IN ('div', 'ex', 'chaos'));
ALTER TABLE backtest_hold DROP CONSTRAINT backtest_hold_unit_check, ADD CONSTRAINT backtest_hold_unit_check CHECK (unit IN ('div', 'ex', 'chaos'));
ALTER TABLE backtest_summary DROP CONSTRAINT backtest_summary_unit_check, ADD CONSTRAINT backtest_summary_unit_check CHECK (unit IN ('div', 'ex', 'chaos'));
ALTER TABLE longterm_item DROP CONSTRAINT longterm_item_unit_check, ADD CONSTRAINT longterm_item_unit_check CHECK (unit IN ('div', 'ex', 'chaos'));
ALTER TABLE longterm_hold DROP CONSTRAINT longterm_hold_unit_check, ADD CONSTRAINT longterm_hold_unit_check CHECK (unit IN ('div', 'ex', 'chaos'));
ALTER TABLE longterm_event DROP CONSTRAINT longterm_event_unit_check, ADD CONSTRAINT longterm_event_unit_check CHECK (unit IN ('div', 'ex', 'chaos'));
ALTER TABLE app_user DROP CONSTRAINT app_user_unit_check, ADD CONSTRAINT app_user_unit_check CHECK (unit IN ('div', 'ex', 'chaos'));
