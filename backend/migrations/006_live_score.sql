-- Live score: a running goal tally per match, kept while a game is played so
-- every screen shows it. Safe to re-run. Runs in one transaction.
--
-- This is not a result: results are still games, and recording or undoing one
-- resets the tally. Ratings are not affected.
BEGIN;

ALTER TABLE tournament_matches          ADD COLUMN IF NOT EXISTS live_score_a INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tournament_matches          ADD COLUMN IF NOT EXISTS live_score_b INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tournament_rotating_matches ADD COLUMN IF NOT EXISTS live_score_a INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tournament_rotating_matches ADD COLUMN IF NOT EXISTS live_score_b INTEGER NOT NULL DEFAULT 0;

ALTER TABLE tournament_matches DROP CONSTRAINT IF EXISTS tournament_matches_live_score_check;
ALTER TABLE tournament_matches ADD CONSTRAINT tournament_matches_live_score_check
    CHECK (live_score_a >= 0 AND live_score_b >= 0);
ALTER TABLE tournament_rotating_matches DROP CONSTRAINT IF EXISTS tournament_rotating_matches_live_score_check;
ALTER TABLE tournament_rotating_matches ADD CONSTRAINT tournament_rotating_matches_live_score_check
    CHECK (live_score_a >= 0 AND live_score_b >= 0);

COMMIT;
