.PHONY: run build migrate-up migrate-file migrate-down test replay-preview replay-apply clean

run:
	go run cmd/api/main.go

build:
	go build -o bin/api cmd/api/main.go

DATABASE_URL ?= postgres://foosball:foosball@localhost:5432/foosball?sslmode=disable

# Applies every migration in order. 001 is not idempotent (its indexes lack IF NOT EXISTS),
# so on an existing database use: make migrate-file FILE=../migrations/002_replay_foundation.sql
migrate-up:
	for f in ../migrations/*.sql; do psql "$(DATABASE_URL)" -v ON_ERROR_STOP=1 -f $$f || exit 1; done

migrate-file:
	psql "$(DATABASE_URL)" -v ON_ERROR_STOP=1 -f $(FILE)

migrate-down:
	psql "postgres://foosball:foosball@localhost:5432/foosball?sslmode=disable" -c "DROP TABLE IF EXISTS game_participants, games, players CASCADE;"

# Database tests need a Postgres to run against and skip without one, e.g.:
#   docker run -d --rm --name foosball-test-pg -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test \
#     -e POSTGRES_DB=test -p 54329:5432 postgres:16-alpine
#   TEST_DATABASE_URL="postgres://test:test@localhost:54329/test?sslmode=disable" make test
test:
	go test -race -count=1 ./...

# Preview how a full replay would change stored ratings (saves nothing).
replay-preview:
	go run ./cmd/replay

# Recompute and save ratings. Take a pg_dump first.
replay-apply:
	go run ./cmd/replay -apply

clean:
	rm -rf bin/
