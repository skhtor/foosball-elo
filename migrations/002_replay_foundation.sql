-- Replay foundation: explicit game order, archived players, safe player deletes.
-- Safe to re-run. Runs in one transaction.
BEGIN;

-- Games are ordered by played_at (then id) when ratings are replayed.
ALTER TABLE games ADD COLUMN IF NOT EXISTS played_at TIMESTAMPTZ;
UPDATE games SET played_at = created_at WHERE played_at IS NULL;
ALTER TABLE games ALTER COLUMN played_at SET DEFAULT NOW();
ALTER TABLE games ALTER COLUMN played_at SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_games_played_at ON games(played_at, id);

-- Players are archived, not deleted, so past games keep both sides.
ALTER TABLE players ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

-- A player with games can no longer be hard-deleted: the cascade used to remove
-- their participant rows and leave one-sided games.
ALTER TABLE game_participants DROP CONSTRAINT IF EXISTS game_participants_player_id_fkey;
ALTER TABLE game_participants
    ADD CONSTRAINT game_participants_player_id_fkey
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE RESTRICT;

COMMIT;
