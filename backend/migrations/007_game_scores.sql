-- Game scores: record whether a game's score was really entered.
-- Applied once (recorded in schema_migrations). Runs in one transaction.
--
-- Before this, the Games page invented a 10-0 score and tournament results could
-- be winner-only (stored as 10-0). Those rows are marked score_recorded = FALSE.
-- From now on every result carries both scores, so new games are always TRUE.
--
-- tournament_matches.score_recorded stays for now; a later change drops it.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'games' AND column_name = 'score_recorded'
    ) THEN
        ALTER TABLE games ADD COLUMN score_recorded BOOLEAN NOT NULL DEFAULT TRUE;

        -- Standalone games: the old Games page stored an invented 10-0.
        UPDATE games SET score_recorded = FALSE WHERE tournament_id IS NULL;

        -- Knockout and round robin games follow their match. Rotating-partners
        -- games always had real scores and stay TRUE.
        UPDATE games g SET score_recorded = m.score_recorded
        FROM tournament_matches m
        WHERE m.game_id = g.id;
    END IF;
END $$;

COMMIT;
