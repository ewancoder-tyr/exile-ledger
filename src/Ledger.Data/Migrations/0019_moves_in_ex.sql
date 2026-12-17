-- The Exalt view (Unit.cs) measures past-league moves against holding Exalted, so it needs the share of leagues agreeing
-- and the worst/best league in Exalted too. The derivers write these from now on; the updates below fill existing rows.
ALTER TABLE lifecycle_move ADD COLUMN agree_ex real NOT NULL DEFAULT 0;
ALTER TABLE unique_lifecycle_move ADD COLUMN lo_ex double precision NOT NULL DEFAULT 0,
                                  ADD COLUMN hi_ex double precision NOT NULL DEFAULT 0,
                                  ADD COLUMN agree_ex real NOT NULL DEFAULT 0;

UPDATE lifecycle_move m SET agree_ex = x.agree
FROM (SELECT mm.hardcore, mm.item_id, mm.from_phase, mm.to_phase,
             avg((sign(b.price_ex / a.price_ex - 1) = sign(mm.median_ex))::int)::real AS agree
      FROM lifecycle_move mm
      JOIN lifecycle_value a ON a.item_id = mm.item_id AND a.phase = mm.from_phase AND a.suspect IS NULL AND a.price_ex > 0
      JOIN lifecycle_value b ON b.item_id = mm.item_id AND b.phase = mm.to_phase AND b.league_id = a.league_id AND b.suspect IS NULL AND b.price_ex > 0
      JOIN league l ON l.id = a.league_id AND l.hardcore = mm.hardcore
      GROUP BY 1, 2, 3, 4) x
WHERE x.hardcore = m.hardcore AND x.item_id = m.item_id AND x.from_phase = m.from_phase AND x.to_phase = m.to_phase;

-- Uniques keep no per-league phase values: approximate (the Div range carried over by the medians' ratio) until the next
-- poe2scout sync (or `ledger scout`) rebuilds the table exactly.
UPDATE unique_lifecycle_move SET
    lo_ex = (1 + lo_div) * (1 + median_ex) / nullif(1 + median_div, 0) - 1,
    hi_ex = (1 + hi_div) * (1 + median_ex) / nullif(1 + median_div, 0) - 1,
    agree_ex = CASE WHEN sign(median_ex) = sign(median_div) THEN agree ELSE 0.5 END
WHERE median_div > -1;
