-- 2026-12-08: anchor rates now come from all three anchor pairs weighted by volume (Pricer.Rates; docs/thirdparty-tools.md
-- §1a). Forgetting how far each league is derived makes the next derive (which runs once after every start) rebuild every
-- league from its first hour, then the curves, lifecycle and long-term tables: the same as `ledger derive --full`.
DELETE FROM derive_state;
