.PHONY: run build migrate-up migrate-file migrate-down test replay-preview replay-apply clean

run:
	go run cmd/api/main.go

build:
	go build -o bin/api cmd/api/main.go

DATABASE_URL ?= postgres://foosball:foosball@localhost:5432/foosball?sslmode=disable
export DATABASE_URL

# Applies pending migrations with the same embedded runner the API runs at startup.
# Already-applied files are recorded in schema_migrations and skipped.
migrate-up:
	go run ./cmd/migrate

# Runs one SQL file directly, bypassing schema_migrations (manual repairs only).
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
