-- Optional match for 3rd place in a knockout: the two semifinal losers play
-- it. It is an ordinary knockout match in the final round at slot 1 (the final
-- is slot 0), so no new table is needed. Safe to re-run.
BEGIN;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS third_place BOOLEAN NOT NULL DEFAULT FALSE;
COMMIT;
