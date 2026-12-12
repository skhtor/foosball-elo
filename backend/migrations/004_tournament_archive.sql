-- Archived tournaments are hidden from the main list and read-only, but keep
-- their games, so ratings don't change. Safe to re-run.
BEGIN;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
COMMIT;
