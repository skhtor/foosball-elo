-- Rotating partners: how the starting order (seed) was set.
-- Applied once (recorded in schema_migrations). Runs in one transaction.
--
-- 'rating' seeds by current Elo, 'manual' keeps the order the organiser listed.
-- It only affects round 1 and who sits out round 1. Existing rows stay 'rating'.
BEGIN;

ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS seeding VARCHAR(10) NOT NULL DEFAULT 'rating' CHECK (seeding IN ('rating','manual'));

COMMIT;
