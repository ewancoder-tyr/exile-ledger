-- Patch-note caveats per item, entered by hand from patch notes and hotfixes (see docs/design.md, "Patch notes").
-- stale/rework/removed/new: past-league history does not apply, so the item gets no lifecycle-based verdict.
-- nerf/buff: history still used, the caveat is shown next to the advice.
CREATE TABLE item_caveat (
    id          serial PRIMARY KEY,
    item_id     integer REFERENCES item (id),
    unique_name text,                                  -- for uniques (not exchange items), matched by name
    effect      text NOT NULL CHECK (effect IN ('stale', 'nerf', 'buff', 'rework', 'new', 'removed')),
    note        text NOT NULL,                         -- what changed, in a sentence
    source      text,                                  -- the patch-note line, quoted
    url         text,
    patch       text,                                  -- e.g. "1.0.0", "1.0.1 hotfix 3"
    active      boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CHECK (item_id IS NOT NULL OR unique_name IS NOT NULL)
);
CREATE INDEX item_caveat_item ON item_caveat (item_id) WHERE active;
