-- Patch caveats: a 'market' effect (drop rate, source or demand changed; the item itself did not; history kept)
-- and a Russian note, since the note is shown on screen (docs/i18n.md).
ALTER TABLE item_caveat DROP CONSTRAINT item_caveat_effect_check;
ALTER TABLE item_caveat ADD CONSTRAINT item_caveat_effect_check
    CHECK (effect IN ('stale', 'nerf', 'buff', 'rework', 'new', 'removed', 'market'));
ALTER TABLE item_caveat ADD COLUMN note_ru text;
