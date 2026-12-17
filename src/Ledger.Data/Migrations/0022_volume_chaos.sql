-- Traded value per hour in Chaos, for the Chaos view (Unit.cs): volume in Ex divided by Ex per Chaos. The derive job writes it
-- from now on; this fills the hours derived before.
INSERT INTO index_hour (league_id, name, hour, value)
SELECT v.league_id, 'volume_chaos', v.hour, v.value / c.value
FROM index_hour v JOIN index_hour c ON c.league_id = v.league_id AND c.hour = v.hour AND c.name = 'chaos_ex' AND c.value > 0
WHERE v.name = 'volume_ex'
ON CONFLICT DO NOTHING;
