.PHONY: run build migrate-up migrate-file migrate-down test clean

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

test:
	go test -v ./...

clean:
	rm -rf bin/
