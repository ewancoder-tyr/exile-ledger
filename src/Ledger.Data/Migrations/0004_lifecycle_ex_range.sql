-- Worst/best league range of phase moves measured in Ex (needed for items priced in Ex, i.e. the Divine).
ALTER TABLE lifecycle_move ADD COLUMN lo_ex double precision NOT NULL DEFAULT 0;
ALTER TABLE lifecycle_move ADD COLUMN hi_ex double precision NOT NULL DEFAULT 0;
