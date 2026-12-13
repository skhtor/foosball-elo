-- Game clock and live score. Safe to re-run. Runs in one transaction.
--
-- A tournament can set a time limit per game. Each match keeps when its clock
-- started, when it was paused (if it is paused now) and how long it has been
-- paused in total, so every screen can work out the same time left:
--
--   elapsed = now - clock_started_at - clock_paused_ms - (now - clock_paused_at, while paused)
--
-- live_score_a / live_score_b are the running tally while a game is played.
-- None of this is a result: results are still games, and recording or undoing
-- one clears these columns. Ratings are not affected.
BEGIN;

ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS game_minutes INTEGER;
ALTER TABLE tournaments DROP CONSTRAINT IF EXISTS tournaments_game_minutes_check;
ALTER TABLE tournaments ADD CONSTRAINT tournaments_game_minutes_check
    CHECK (game_minutes IS NULL OR game_minutes BETWEEN 1 AND 60);

ALTER TABLE tournament_matches ADD COLUMN IF NOT EXISTS clock_started_at TIMESTAMPTZ;
ALTER TABLE tournament_matches ADD COLUMN IF NOT EXISTS clock_paused_at  TIMESTAMPTZ;
ALTER TABLE tournament_matches ADD COLUMN IF NOT EXISTS clock_paused_ms  BIGINT NOT NULL DEFAULT 0;
ALTER TABLE tournament_matches ADD COLUMN IF NOT EXISTS live_score_a     INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tournament_matches ADD COLUMN IF NOT EXISTS live_score_b     INTEGER NOT NULL DEFAULT 0;

ALTER TABLE tournament_rotating_matches ADD COLUMN IF NOT EXISTS clock_started_at TIMESTAMPTZ;
ALTER TABLE tournament_rotating_matches ADD COLUMN IF NOT EXISTS clock_paused_at  TIMESTAMPTZ;
ALTER TABLE tournament_rotating_matches ADD COLUMN IF NOT EXISTS clock_paused_ms  BIGINT NOT NULL DEFAULT 0;
ALTER TABLE tournament_rotating_matches ADD COLUMN IF NOT EXISTS live_score_a     INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tournament_rotating_matches ADD COLUMN IF NOT EXISTS live_score_b     INTEGER NOT NULL DEFAULT 0;

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['tournament_matches', 'tournament_rotating_matches'] LOOP
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', t, t || '_clock_check');
        EXECUTE format($c$ALTER TABLE %I ADD CONSTRAINT %I CHECK (
            clock_paused_ms >= 0 AND live_score_a >= 0 AND live_score_b >= 0
            AND (clock_paused_at IS NULL OR clock_started_at IS NOT NULL))$c$, t, t || '_clock_check');
    END LOOP;
END $$;

COMMIT;
