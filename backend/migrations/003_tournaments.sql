-- Tournaments: round robin and knockout stages whose results are ordinary games,
-- so they count towards ratings. Safe to re-run. Runs in one transaction.
--
--   tournaments 1--* tournament_entrants 1--* tournament_entrant_players *--1 players
--        |
--        1--* tournament_matches --0..1 games (games.tournament_id points back)
BEGIN;

CREATE TABLE IF NOT EXISTS tournaments (
    id            SERIAL PRIMARY KEY,
    name          VARCHAR(100) NOT NULL,
    game_type     VARCHAR(20)  NOT NULL CHECK (game_type IN ('singles', 'doubles')),
    format        VARCHAR(30)  NOT NULL CHECK (format IN ('knockout', 'round_robin', 'round_robin_knockout')),
    -- How many go from the round robin into the knockout. Only for round_robin_knockout.
    advance_count INTEGER CHECK (advance_count IS NULL OR advance_count >= 2),
    stage         VARCHAR(20)  NOT NULL CHECK (stage IN ('round_robin', 'knockout')),
    -- Bumped on every change, so viewers can tell their copy is stale.
    version       INTEGER      NOT NULL DEFAULT 1,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CHECK ((format = 'round_robin_knockout') = (advance_count IS NOT NULL))
);

-- A singles entrant has one player, a doubles entrant two. Teams are fixed for the event.
CREATE TABLE IF NOT EXISTS tournament_entrants (
    id            SERIAL PRIMARY KEY,
    tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    seed          INTEGER NOT NULL CHECK (seed >= 1),
    UNIQUE (tournament_id, seed)
);

CREATE TABLE IF NOT EXISTS tournament_entrant_players (
    entrant_id    INTEGER NOT NULL REFERENCES tournament_entrants(id) ON DELETE CASCADE,
    tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    player_id     INTEGER NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
    PRIMARY KEY (entrant_id, player_id),
    UNIQUE (tournament_id, player_id)  -- a player is in at most one team per tournament
);

-- A knockout match in round r, slot s feeds round r+1, slot s/2 (even slots side A).
CREATE TABLE IF NOT EXISTS tournament_matches (
    id             SERIAL PRIMARY KEY,
    tournament_id  INTEGER     NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    stage          VARCHAR(20) NOT NULL CHECK (stage IN ('round_robin', 'knockout')),
    round          INTEGER     NOT NULL CHECK (round >= 1),
    slot           INTEGER     NOT NULL CHECK (slot >= 0),
    entrant_a      INTEGER REFERENCES tournament_entrants(id) ON DELETE CASCADE,
    entrant_b      INTEGER REFERENCES tournament_entrants(id) ON DELETE CASCADE,
    winner         INTEGER REFERENCES tournament_entrants(id) ON DELETE CASCADE,
    bye            BOOLEAN     NOT NULL DEFAULT FALSE,
    game_id        INTEGER UNIQUE REFERENCES games(id) ON DELETE RESTRICT,
    -- False when only the winner was entered; the game then stores 10-0.
    score_recorded BOOLEAN     NOT NULL DEFAULT FALSE,
    UNIQUE (tournament_id, stage, round, slot),
    CHECK (winner IS NULL OR winner = entrant_a OR winner = entrant_b),
    CHECK (game_id IS NULL OR winner IS NOT NULL),
    CHECK (NOT bye OR (entrant_b IS NULL AND game_id IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_tournament_matches_tournament ON tournament_matches(tournament_id);

ALTER TABLE games ADD COLUMN IF NOT EXISTS tournament_id INTEGER REFERENCES tournaments(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_games_tournament_id ON games(tournament_id);

COMMIT;
