// Command replay recomputes every rating from the full game history.
//
// By default it only previews: it runs the real replay inside a transaction,
// prints how each player's rating would change, and rolls back. Pass -apply to
// keep the result.
//
//	go run ./cmd/replay            # preview, changes nothing
//	go run ./cmd/replay -apply     # recompute and save
//
// Take a backup first (pg_dump) before using -apply on real data.
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"sort"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
)

type snapshot struct {
	Name        string
	Rating      int
	GamesPlayed int
}

func main() {
	apply := flag.Bool("apply", false, "save the recomputed ratings (default is preview only)")
	flag.Parse()

	godotenv.Load()
	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		dbURL = "postgres://foosball:foosball@localhost:5432/foosball?sslmode=disable"
	}

	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		log.Fatal("Unable to connect to database: ", err)
	}
	defer pool.Close()

	changed, err := run(ctx, pool, *apply, os.Stdout)
	if err != nil {
		log.Fatal(err)
	}

	switch {
	case *apply:
		fmt.Printf("\nApplied. %d player(s) changed.\n", changed)
	case changed == 0:
		fmt.Println("\nNothing would change. Ratings already match the game history.")
	default:
		fmt.Printf("\nPreview only, nothing was saved. %d player(s) would change. Run with -apply to save.\n", changed)
	}
}

// run replays inside one transaction and prints the differences. It commits
// only when apply is true.
func run(ctx context.Context, pool *pgxpool.Pool, apply bool, out *os.File) (int, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)

	if err := repository.LockRatings(ctx, tx); err != nil {
		return 0, err
	}
	before, err := snapshotPlayers(ctx, tx)
	if err != nil {
		return 0, err
	}
	if err := repository.Replay(ctx, tx); err != nil {
		return 0, err
	}
	after, err := snapshotPlayers(ctx, tx)
	if err != nil {
		return 0, err
	}

	ids := make([]int, 0, len(after))
	for id := range after {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool { return after[ids[i]].Name < after[ids[j]].Name })

	changed := 0
	fmt.Fprintf(out, "%-24s %8s %8s %7s   %s\n", "PLAYER", "STORED", "REPLAYED", "CHANGE", "GAMES")
	for _, id := range ids {
		b, a := before[id], after[id]
		if b.Rating == a.Rating && b.GamesPlayed == a.GamesPlayed {
			continue
		}
		changed++
		fmt.Fprintf(out, "%-24s %8d %8d %+7d   %d -> %d\n", a.Name, b.Rating, a.Rating, a.Rating-b.Rating, b.GamesPlayed, a.GamesPlayed)
	}

	if apply {
		if err := tx.Commit(ctx); err != nil {
			return 0, err
		}
	}
	return changed, nil
}

func snapshotPlayers(ctx context.Context, tx pgx.Tx) (map[int]snapshot, error) {
	rows, err := tx.Query(ctx, `SELECT id, name, rating, games_played FROM players`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(map[int]snapshot)
	for rows.Next() {
		var id int
		var s snapshot
		if err := rows.Scan(&id, &s.Name, &s.Rating, &s.GamesPlayed); err != nil {
			return nil, err
		}
		out[id] = s
	}
	return out, rows.Err()
}
