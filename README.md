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
- `POST /api/games` - Record game and update ratings. Optional `played_at` places a late entry.
- `PUT /api/games/{id}` - Correct a game's scores
- `DELETE /api/games/{id}` - Undo a game
- `GET /api/leaderboard` - Get current rankings

### Tournaments

Formats: `knockout`, `round_robin`, and `round_robin_knockout` (a round robin, then a knockout
for the top `advance_count`). Results are ordinary games, so they count towards ratings.

- `GET /api/tournaments` - List tournaments, unfinished first (`?include_archived=true` for archived ones too)
- `POST /api/tournaments` - Create: `{"name", "game_type", "format", "advance_count", "teams": [[player ids], ...]}`.
  Knockout seeds by current rating; round robin keeps the order given.
- `GET /api/tournaments/{id}` - Entrants, matches, round robin table, `next_match_ids`, and a
  `knockout_preview` once the round robin is complete
- `POST /api/tournaments/{id}/archive` / `unarchive` - Hide it from the list and make it read-only, or
  restore it. Its games keep counting towards ratings.
- `DELETE /api/tournaments/{id}` - Delete it and its games; ratings are recalculated
- `GET /api/tournaments/{id}/events` - Server-sent events for live pages (no token needed). Sends
  `event: changed` with `{"tournament_id", "version"}` on connect and after every change to the
  tournament, `event: deleted` when it is deleted, and a `: ping` every 25s. Events carry no state;
  pages refetch the tournament when the version is newer. Single backend instance only (the broker is
  in memory), and a proxy in front of the API must not buffer the stream.
- `POST /api/tournaments/{id}/knockout` - End the round robin and build the bracket (409 if teams
  are tied for the last place; add scores to break the tie)
- `POST /api/tournaments/{id}/matches/{matchID}/result` - `{"winner_entrant_id", "score_a", "score_b"}`;
  scores are optional (both or neither)
- `PUT /api/tournaments/{id}/matches/{matchID}/result` - Correct a result. If a knockout winner
  changes and later matches were played with the old winner, it returns 409 listing them in
  `details.undone`; repeat with `?confirm=true` to clear them. `?preview=true` lists them without saving.
- `DELETE /api/tournaments/{id}/matches/{matchID}/result` - Undo a result (same `preview` / `confirm`)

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
