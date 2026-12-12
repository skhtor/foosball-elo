# Foosball Elo Rating System

Web application for tracking foosball ratings using Elo algorithm. Supports singles and doubles games with dynamic team compositions.

## Tech Stack

- **Backend**: Go 1.21+ with Chi router
- **Frontend**: React + Vite
- **Database**: PostgreSQL

## Local Development

```bash
# Start PostgreSQL
docker-compose up -d postgres

# Run migrations
cd backend
make migrate-up

# Run backend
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
Recording, editing or deleting any game replays the whole history under a database lock, so ratings
always match the game list. Players are archived instead of deleted so past games keep both sides.

Before the first deploy of this version, preview how the replay changes today's stored ratings:

```bash
pg_dump "$DATABASE_URL" > backup.sql   # take a backup first
cd backend
make migrate-file FILE=../migrations/002_replay_foundation.sql
make replay-preview                    # shows stored vs replayed ratings, saves nothing
make replay-apply                      # saves them
```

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
