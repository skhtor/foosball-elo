-- Rotating partners (Mexicano): doubles where partners change every round and
-- players are ranked on their own. Results are ordinary games, so they count
-- towards ratings. An optional knockout final for the top 4, 8 or 16 uses the
-- existing entrants and matches tables. Safe to re-run. Runs in one transaction.
--
--   tournaments 1--* tournament_roster *--1 players
--        |
--        1--* tournament_rotating_matches --0..1 games
--
-- Existing tournaments are unchanged: the replaced checks allow everything the
-- old ones did.
BEGIN;

ALTER TABLE tournaments DROP CONSTRAINT IF EXISTS tournaments_format_check;
ALTER TABLE tournaments ADD CONSTRAINT tournaments_format_check
    CHECK (format IN ('knockout', 'round_robin', 'round_robin_knockout', 'rotating_partners'));

-- 'rotating' is the rounds stage; a rotating event moves to 'knockout' when its final starts.
ALTER TABLE tournaments DROP CONSTRAINT IF EXISTS tournaments_stage_check;
ALTER TABLE tournaments ADD CONSTRAINT tournaments_stage_check
    CHECK (stage IN ('round_robin', 'knockout', 'rotating'));

-- advance_count is the knockout size: required for round_robin_knockout,
-- optional for rotating_partners (its final: top 4, 8 or 16), absent otherwise.
ALTER TABLE tournaments DROP CONSTRAINT IF EXISTS tournaments_check;
ALTER TABLE tournaments DROP CONSTRAINT IF EXISTS tournaments_advance_count_format_check;
ALTER TABLE tournaments ADD CONSTRAINT tournaments_advance_count_format_check CHECK (
    CASE format
        WHEN 'round_robin_knockout' THEN advance_count IS NOT NULL
        WHEN 'rotating_partners'    THEN advance_count IS NULL OR advance_count IN (4, 8, 16)
        ELSE advance_count IS NULL
    END);

-- Planned number of rounds. Only rotating_partners has rounds set up front.
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS rounds INTEGER;
ALTER TABLE tournaments DROP CONSTRAINT IF EXISTS tournaments_rounds_check;
ALTER TABLE tournaments ADD CONSTRAINT tournaments_rounds_check
    CHECK ((format = 'rotating_partners') = (rounds IS NOT NULL) AND (rounds IS NULL OR rounds BETWEEN 1 AND 15));

-- Everyone taking part. Seed 1 is the highest rated when the event was created.
CREATE TABLE IF NOT EXISTS tournament_roster (
    tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    player_id     INTEGER NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
    seed          INTEGER NOT NULL CHECK (seed >= 1),
    PRIMARY KEY (tournament_id, player_id),
    UNIQUE (tournament_id, seed)
);

-- One 2v2 game in a round: a1 + a2 against b1 + b2. Rounds are drawn one at a
-- time, once the previous round is finished. Anyone in the roster who is not in
-- a round's games sits that round out.
CREATE TABLE IF NOT EXISTS tournament_rotating_matches (
    id            SERIAL PRIMARY KEY,
    tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    round         INTEGER NOT NULL CHECK (round >= 1),
    court         INTEGER NOT NULL CHECK (court >= 0),
    a1            INTEGER NOT NULL,
    a2            INTEGER NOT NULL,
    b1            INTEGER NOT NULL,
    b2            INTEGER NOT NULL,
    game_id       INTEGER UNIQUE REFERENCES games(id) ON DELETE RESTRICT,
    UNIQUE (tournament_id, round, court),
    FOREIGN KEY (tournament_id, a1) REFERENCES tournament_roster (tournament_id, player_id) ON DELETE CASCADE,
    FOREIGN KEY (tournament_id, a2) REFERENCES tournament_roster (tournament_id, player_id) ON DELETE CASCADE,
    FOREIGN KEY (tournament_id, b1) REFERENCES tournament_roster (tournament_id, player_id) ON DELETE CASCADE,
    FOREIGN KEY (tournament_id, b2) REFERENCES tournament_roster (tournament_id, player_id) ON DELETE CASCADE,
    CHECK (a1 <> a2 AND a1 <> b1 AND a1 <> b2 AND a2 <> b1 AND a2 <> b2 AND b1 <> b2)
);
CREATE INDEX IF NOT EXISTS idx_tournament_rotating_matches_tournament ON tournament_rotating_matches(tournament_id);

COMMIT;
