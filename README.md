# Lorenzo Cup

Foosball ratings and tournaments for the office table.

Web application for tracking foosball ratings using Elo algorithm. Supports singles and doubles games with dynamic team compositions.

## Tech Stack

- **Backend**: Go 1.21+ with Chi router
- **Frontend**: React + Vite
- **Database**: PostgreSQL

## Local Development

```bash
# Start PostgreSQL
docker-compose up -d postgres

# Run backend (it applies any pending migrations on startup)
cd backend
make run

# Run frontend (separate terminal)
cd frontend
npm install
npm run dev
```

## Configuration

The backend refuses to start without a write token. Set `WRITE_TOKEN` (see `backend/.env.example`),
or `ALLOW_INSECURE_WRITES=true` for local development only. Every `POST`, `PUT` and `DELETE`
must send `Authorization: Bearer <WRITE_TOKEN>`. Reads stay open.

## How ratings work

Ratings are a replay of every game in order (`played_at`, then id), starting everyone at 1500.
After each game, each player's rating changes by `K × (result − expected)`, where the expected result
comes from each team's average rating. New players use K = 48 for their first 10 games so their
rating settles faster, then K = 32. Because each player uses their own K, teammates can move by
different amounts. Recording, editing or deleting any game replays the whole history under a
database lock, so ratings always match the game list. Players are archived instead of deleted so past
games keep both sides.

To preview how a full replay would change stored ratings, or to apply it (take a backup first):

```bash
cd backend
make replay-preview   # shows stored vs replayed ratings, saves nothing
make replay-apply     # saves them
```

## Database migrations

Migrations live in `backend/migrations/*.sql` and are embedded in the API binary. On startup the API
applies any pending ones under a Postgres advisory lock and records them in `schema_migrations`. A
failed migration stops the server from starting, so a Kubernetes rollout fails while the old pod
keeps serving.

To add one, create the next numbered file (for example `005_something.sql`) and write it so it is safe
to re-run. It may wrap itself in `BEGIN;` / `COMMIT;` lines; the runner strips those and runs the file
and its record in one transaction.

To migrate without starting the server: `cd backend && make migrate-up`. Set `SKIP_MIGRATIONS=true` to
start the API without migrating.

## Tests

`go test` runs the unit tests. Database tests run when `TEST_DATABASE_URL` points at a Postgres
(CI starts one). See the comment above `make test` in `backend/Makefile`.

## API Endpoints

- `GET /api/health` - Health check
- `GET /api/players` - List active players (`?include_archived=true` for all)
- `POST /api/players` - Create player
- `PUT /api/players/{id}` - Rename player
- `POST /api/players/{id}/archive` / `unarchive` - Hide or restore a player
- `DELETE /api/players/{id}` - Delete a player with no games (409 otherwise; archive instead)
- `GET /api/games` - List games, newest first. Page with `limit`, `before` (the last game's
  `played_at`) and `before_id`. Filter with `player_id`.
- `POST /api/games` - Record game and update ratings. Both team `score`s are required (400 "enter both scores" otherwise; no negatives or ties). Optional `played_at` places a late entry.
- `PUT /api/games/{id}` - Correct a game's scores: `{"team1_score", "team2_score"}`, both required
- `DELETE /api/games/{id}` - Undo a game
- `GET /api/leaderboard` - Get current rankings

### Tournaments

Formats: `knockout`, `round_robin`, `round_robin_knockout` (a round robin, then a knockout
for the top `advance_count`), and `rotating_partners`. Results are ordinary games, so they count
towards ratings.

`rotating_partners` (Mexicano) is doubles with a new partner every round, ranked per player:
- Points are the goals your team scored, then goal difference, then wins. Sitting out scores 0.
- Round 1 groups players by rating in blocks of 4 (1st+4th v 2nd+3rd, 5th+8th v 6th+7th, ...).
  Later rounds group by the current standings. Within a block, the split that repeats the fewest
  earlier partnerships wins; a repeat is allowed when every split has one.
- Seeding is by rating by default. Send `"seeding": "manual"` to use the order of `players` as the
  seed order (first = seed 1). It only affects round 1 and who sits out round 1 (the last seeds).
- If the player count isn't a multiple of 4, the extra players sit out: those who have sat out
  least, then longest ago, then lowest in the standings.
- Each round is drawn when the round before is finished.
- Setup suggests the fairest number of rounds: the shortest count where everyone sits out equally
  (players ÷ gcd(players, players mod 4): 9 players → 9 rounds, 10 → 5, 6 → 3). If that is over 15,
  it picks the most even count from 8 to 15. With no sit-outs (4, 8, 12... players) it suggests
  players − 1 rounds, at most 8. It also shows the number of games (tables × rounds, plus
  final size ÷ 2 − 1 for a final) and how many each player gets.
- An optional final for the top 4, 8 or 16 (`advance_count`) pairs the qualifiers in blocks of 4
  the same way, and each block's two teams meet in the first knockout round.

- `GET /api/tournaments` - List tournaments, unfinished first (`?include_archived=true` for archived ones too)
- `POST /api/tournaments` - Create: `{"name", "game_type", "format", "advance_count", "teams": [[player ids], ...]}`.
  Knockout seeds by current rating; round robin keeps the order given. Add `"third_place": true`
  for a match for 3rd place between the semifinal losers (needs 4+ teams in the knockout; for
  rotating partners, a final for the top 8 or 16). The tournament is finished once the final and
  the 3rd place match are both played; `third_place_name` is its winner. For `rotating_partners`
  send `{"name", "game_type": "doubles", "format": "rotating_partners", "players": [ids], "rounds": 1-15}`
  and optionally `"advance_count": 4|8|16` for a final. Players are seeded by rating;
  add `"seeding": "manual"` to seed them in the order listed (rotating partners only, else 400).
  The detail returns `seeding` (`rating` or `manual`).
- `GET /api/tournaments/{id}` - Entrants, matches, round robin table, `next_match_ids`, and a
  `knockout_preview` once the round robin is complete. Rotating events also have `players`,
  `rotating_matches`, `player_standings`, `rotating_sits_out`, `current_round`,
  `next_rotating_match_ids` and, with a final, `final_preview`
- `POST /api/tournaments/{id}/archive` / `unarchive` - Hide it from the list and make it read-only, or
  restore it. Its games keep counting towards ratings.
- `DELETE /api/tournaments/{id}` - Delete it and its games; ratings are recalculated
- `GET /api/tournaments/{id}/events` - Server-sent events for live pages (no token needed). Sends
  `event: changed` with `{"tournament_id", "version"}` on connect and after every change to the
  tournament, `event: deleted` when it is deleted, and a `: ping` every 25s. Events carry no state;
  pages refetch the tournament when the version is newer. Single backend instance only (the broker is
  in memory), and a proxy in front of the API must not buffer the stream.
- `POST /api/tournaments/{id}/knockout` - End the round robin and build the bracket (409 if teams
  are tied for the last place; add scores to break the tie). For `rotating_partners`, start the
  final once every round is played (409 with `details.tied_player_ids` if players are tied for the
  last place)
- `POST /api/tournaments/{id}/matches/{matchID}/result` - `{"winner_entrant_id", "score_a", "score_b"}`;
  both scores are required and the winner must have the higher score (400 "enter both scores" otherwise)
- `PUT /api/tournaments/{id}/matches/{matchID}/result` - Correct a result. If a knockout winner
  changes and later matches were played with the old winner, it returns 409 listing them in
  `details.undone`; repeat with `?confirm=true` to clear them. `?preview=true` lists them without saving.
- `DELETE /api/tournaments/{id}/matches/{matchID}/result` - Undo a result (same `preview` / `confirm`)
- `POST /api/tournaments/{id}/rotating/{matchID}/result` - `{"score_a", "score_b"}`, both required.
  Finishing a round draws the next one.
- `PUT /api/tournaments/{id}/rotating/{matchID}/result` - Correct the scores. Rounds already drawn
  stay as they are.
- `DELETE /api/tournaments/{id}/rotating/{matchID}/result` - Undo a result. Results in later rounds
  must be undone first; a later round that was drawn but not started is removed, which needs
  `?confirm=true` (`?preview=true` lists it in `undone`)
- `PUT /api/tournaments/{id}/rounds` - `{"rounds": 1-15}`: add rounds (drawn straight away if the
  last one is finished) or end early (removes drawn rounds with no results)

Every game object has `score_recorded`. It is `false` only for games from before scores were required
(an invented 10-0 or a winner-only result); correcting such a game's scores sets it to `true`.

Tournament games can't be edited or deleted through `/api/games`; use the tournament endpoints.

## Example API Calls

### Create a player
```bash
curl -X POST http://localhost:8080/api/players \
  -H "Authorization: Bearer $WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name": "Alice"}'
```

### Record a singles game
```bash
curl -X POST http://localhost:8080/api/games \
  -H "Authorization: Bearer $WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "game_type": "singles",
    "teams": [
      {"player_ids": [1], "score": 10},
      {"player_ids": [2], "score": 8}
    ]
  }'
```

### Record a doubles game
```bash
curl -X POST http://localhost:8080/api/games \
  -H "Authorization: Bearer $WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "game_type": "doubles",
    "teams": [
      {"player_ids": [1, 2], "score": 10},
      {"player_ids": [3, 4], "score": 7}
    ]
  }'
```

## TV view

A read-only, full-screen display for a wall TV. It is available in the public build only.

- `/tv` follows a tournament automatically: the newest one that is not finished and not archived, or, when none is running, the newest non-archived one. With no tournaments it shows "No tournament yet." The list is re-checked every 30 seconds, so a newly created tournament appears by itself.
- `/tv/<id>` stays on that tournament.

It shows what is up next and the leaderboard (the bracket during a knockout, the podium when finished). It updates live, polls every 30 seconds as a fallback, and keeps the last data on screen if the connection drops.

