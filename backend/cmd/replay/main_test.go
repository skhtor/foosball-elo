package main

import (
	"context"
	"os"
	"testing"

	"github.com/sassoonkuyumcian/foosball-elo/internal/testdb"
)

func seedDrift(t *testing.T) (context.Context, func() int) {
	t.Helper()
	ctx := context.Background()
	pool := testdb.New(t)

	// One game: player 1 beat player 2. Then force the stored ratings to be wrong,
	// as the old edit/undo bugs could.
	if _, err := pool.Exec(ctx, `
		INSERT INTO players (name, rating, games_played) VALUES ('Ann', 1700, 1), ('Ben', 1300, 1), ('Cy', 1500, 0);
		INSERT INTO games (game_type) VALUES ('singles');
		INSERT INTO game_participants (game_id, player_id, team, score, rating_before, rating_after)
			VALUES (1, 1, 1, 10, 1500, 1524), (1, 2, 2, 3, 1500, 1476);`); err != nil {
		t.Fatal(err)
	}

	devnull, err := os.OpenFile(os.DevNull, os.O_WRONLY, 0)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { devnull.Close() })

	// Return a function that previews, so each test can pick apply or not.
	return ctx, func() int {
		changed, err := run(ctx, pool, false, devnull)
		if err != nil {
			t.Fatal(err)
		}
		return changed
	}
}

func TestPreviewReportsDriftAndSavesNothing(t *testing.T) {
	ctx, preview := seedDrift(t)
	_ = ctx
	if got := preview(); got != 2 {
		t.Fatalf("players that would change = %d, want 2 (Ann and Ben)", got)
	}
	// Running the preview twice gives the same answer: the first one rolled back.
	if got := preview(); got != 2 {
		t.Fatalf("second preview = %d, want 2 (preview must not save)", got)
	}
}

func TestApplySavesAndThenNothingChanges(t *testing.T) {
	ctx := context.Background()
	pool := testdb.New(t)
	if _, err := pool.Exec(ctx, `
		INSERT INTO players (name, rating, games_played) VALUES ('Ann', 1700, 1), ('Ben', 1300, 1);
		INSERT INTO games (game_type) VALUES ('singles');
		INSERT INTO game_participants (game_id, player_id, team, score, rating_before, rating_after)
			VALUES (1, 1, 1, 10, 1500, 1524), (1, 2, 2, 3, 1500, 1476);`); err != nil {
		t.Fatal(err)
	}
	devnull, _ := os.OpenFile(os.DevNull, os.O_WRONLY, 0)
	defer devnull.Close()

	changed, err := run(ctx, pool, true, devnull)
	if err != nil || changed != 2 {
		t.Fatalf("apply: changed=%d err=%v", changed, err)
	}
	var rating int
	if err := pool.QueryRow(ctx, `SELECT rating FROM players WHERE name = 'Ann'`).Scan(&rating); err != nil || rating != 1524 {
		t.Fatalf("Ann rating = %d (err %v), want 1524", rating, err)
	}
	if changed, err := run(ctx, pool, false, devnull); err != nil || changed != 0 {
		t.Fatalf("after apply, preview changed=%d err=%v, want 0", changed, err)
	}
}
