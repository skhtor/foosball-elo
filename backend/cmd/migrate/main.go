// Command migrate applies pending migrations and exits. Used by `make migrate-up`.
package main

import (
	"context"
	"log"
	"os"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
	"github.com/sassoonkuyumcian/foosball-elo/internal/migrate"
	"github.com/sassoonkuyumcian/foosball-elo/migrations"
)

func main() {
	godotenv.Load()
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		url = "postgres://foosball:foosball@localhost:5432/foosball?sslmode=disable"
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		log.Fatal("Unable to connect to database:", err)
	}
	defer pool.Close()
	if _, err := migrate.Run(ctx, pool, migrations.FS, log.Printf); err != nil {
		pool.Close()
		log.Fatal("Migration failed: ", err)
	}
}
