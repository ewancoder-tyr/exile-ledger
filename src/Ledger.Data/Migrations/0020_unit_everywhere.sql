-- The rest of the Exalt view (Unit.cs): what was measured against holding Divines only is now also measured against holding
-- Exalted. unit = 'div' | 'ex'; in 'ex' rows the "..._div" columns are in Exalted and the "..._ex" ones in Divines, like the API.
-- The 'ex' rows are filled by the next backtest and derive run.
ALTER TABLE backtest_prediction ADD COLUMN unit text NOT NULL DEFAULT 'div' CHECK (unit IN ('div', 'ex'));
ALTER TABLE backtest_prediction DROP CONSTRAINT backtest_prediction_pkey;
ALTER TABLE backtest_prediction ADD PRIMARY KEY (unit, kind, mode, league_id, item_id, from_phase, to_phase);
ALTER TABLE backtest_pick ADD COLUMN unit text NOT NULL DEFAULT 'div' CHECK (unit IN ('div', 'ex'));
ALTER TABLE backtest_pick DROP CONSTRAINT backtest_pick_pkey;
ALTER TABLE backtest_pick ADD PRIMARY KEY (unit, mode, league_id, item_id, from_phase, to_phase, list);
ALTER TABLE backtest_hold ADD COLUMN unit text NOT NULL DEFAULT 'div' CHECK (unit IN ('div', 'ex'));
ALTER TABLE backtest_hold DROP CONSTRAINT backtest_hold_pkey;
ALTER TABLE backtest_hold ADD PRIMARY KEY (unit, mode, league_id, from_phase, to_phase);
ALTER TABLE backtest_summary ADD COLUMN unit text NOT NULL DEFAULT 'div' CHECK (unit IN ('div', 'ex'));
ALTER TABLE backtest_summary DROP CONSTRAINT backtest_summary_pkey;
ALTER TABLE backtest_summary ADD PRIMARY KEY (unit, kind, mode, from_phase, to_phase);

ALTER TABLE longterm_item ADD COLUMN unit text NOT NULL DEFAULT 'div' CHECK (unit IN ('div', 'ex'));
ALTER TABLE longterm_item DROP CONSTRAINT longterm_item_pkey;
ALTER TABLE longterm_item ADD PRIMARY KEY (unit, league_id, segment, item_id);
ALTER TABLE longterm_hold ADD COLUMN unit text NOT NULL DEFAULT 'div' CHECK (unit IN ('div', 'ex'));
ALTER TABLE longterm_hold DROP CONSTRAINT longterm_hold_pkey;
ALTER TABLE longterm_hold ADD PRIMARY KEY (unit, league_id, segment, item_id, horizon_d);
ALTER TABLE longterm_event ADD COLUMN unit text NOT NULL DEFAULT 'div' CHECK (unit IN ('div', 'ex'));
ALTER TABLE longterm_event DROP CONSTRAINT longterm_event_pkey;
ALTER TABLE longterm_event ADD PRIMARY KEY (unit, league_id, segment, item_id, kind);

-- The latest z and RSI measured in Exalted ({"z":..,"rsi":..}); null until derived.
ALTER TABLE item_latest ADD COLUMN signals_ex jsonb;

-- The unit for messages written away from the browser (Telegram, push), stored when the user switches, like lang.
ALTER TABLE app_user ADD COLUMN unit text NOT NULL DEFAULT 'div' CHECK (unit IN ('div', 'ex'));
