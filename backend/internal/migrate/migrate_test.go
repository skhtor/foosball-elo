package migrate_test

import (
	"context"
	"io/fs"
	"strings"
	"sync"
	"testing"
	"testing/fstest"

	"github.com/sassoonkuyumcian/foosball-elo/internal/migrate"
	"github.com/sassoonkuyumcian/foosball-elo/internal/testdb"
	"github.com/sassoonkuyumcian/foosball-elo/migrations"
)

var versions = []string{"001_init", "002_replay_foundation", "003_tournaments", "004_tournament_archive", "005_rotating_partners", "006_third_place", "007_game_scores", "008_tournament_seeding"}

func TestFreshSchemaAndSecondRun(t *testing.T) {
	ctx := context.Background()
	pool := testdb.NewEmpty(t)

	applied, err := migrate.Run(ctx, pool, migrations.FS, t.Logf)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(applied, ",") != strings.Join(versions, ",") {
		t.Fatalf("applied %v", applied)
	}
	var n int
	pool.QueryRow(ctx, "SELECT COUNT(*) FROM schema_migrations").Scan(&n)
	if n != len(versions) {
		t.Fatalf("recorded %d", n)
	}
	applied, err = migrate.Run(ctx, pool, migrations.FS, t.Logf)
	if err != nil || len(applied) != 0 {
		t.Fatalf("second run: %v %v", applied, err)
	}
}

func TestLiveUpgradePath(t *testing.T) {
	ctx := context.Background()
	pool := testdb.NewEmpty(t)

	// Old way: raw SQL files, no schema_migrations.
	files, _ := fs.Glob(migrations.FS, "*.sql")
	for _, f := range files {
		b, _ := fs.ReadFile(migrations.FS, f)
		if _, err := pool.Exec(ctx, string(b)); err != nil {
			t.Fatalf("old-way %s: %v", f, err)
		}
	}
	mustExec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	mustExec(`INSERT INTO players (name) VALUES ('a'),('b'),('c'),('d')`)
	mustExec(`INSERT INTO games (game_type, played_at) VALUES ('singles','2024-01-02 03:04:05+00'),('doubles','2024-02-03 04:05:06+00')`)
	mustExec(`INSERT INTO game_participants (game_id, player_id, team, score, rating_before, rating_after)
		SELECT g.id, p.id, CASE WHEN p.name IN ('a','c') THEN 1 ELSE 2 END, 10, 1500, 1500
		FROM games g JOIN players p ON (g.game_type='doubles' OR p.name IN ('a','b'))`)
	mustExec(`INSERT INTO tournaments (name, game_type, format, stage) VALUES ('cup','singles','round_robin','round_robin')`)

	counts := func() []int {
		out := []int{}
		for _, tbl := range []string{"players", "games", "game_participants", "tournaments", "participant_results"} {
			var n int
			if err := pool.QueryRow(ctx, "SELECT COUNT(*) FROM "+tbl).Scan(&n); err != nil {
				t.Fatalf("count %s: %v", tbl, err)
			}
			out = append(out, n)
		}
		return out
	}
	playedAt := func() string {
		var s string
		pool.QueryRow(ctx, "SELECT string_agg(played_at::text, ',' ORDER BY id) FROM games").Scan(&s)
		return s
	}
	before, beforeAt := counts(), playedAt()
	if before[1] != 2 || before[2] != 6 || before[3] != 1 || before[4] != 6 {
		t.Fatalf("unexpected seed counts %v", before)
	}

	applied, err := migrate.Run(ctx, pool, migrations.FS, t.Logf)
	if err != nil {
		t.Fatalf("runner on live-shaped db: %v", err)
	}
	if len(applied) != len(versions) {
		t.Fatalf("applied %v", applied)
	}
	var n int
	pool.QueryRow(ctx, "SELECT COUNT(*) FROM schema_migrations").Scan(&n)
	if n != len(versions) {
		t.Fatalf("recorded %d", n)
	}
	after := counts()
	for i := range before {
		if before[i] != after[i] {
			t.Fatalf("counts changed %v -> %v", before, after)
		}
	}
	if got := playedAt(); got != beforeAt {
		t.Fatalf("played_at changed %q -> %q", beforeAt, got)
	}
	var del string
	pool.QueryRow(ctx, `SELECT confdeltype::text FROM pg_constraint
		WHERE conname='game_participants_player_id_fkey' AND connamespace = current_schema()::regnamespace`).Scan(&del)
	if del != "r" {
		t.Fatalf("FK confdeltype %q, want r (RESTRICT)", del)
	}
	var won int
	pool.QueryRow(ctx, "SELECT COUNT(*) FROM participant_results WHERE won").Scan(&won)
	if won == 0 {
		t.Fatal("participant_results view returned no winners")
	}
}

func TestFailingMigrationRollsBack(t *testing.T) {
	ctx := context.Background()
	pool := testdb.NewEmpty(t)
	fsys := fstest.MapFS{
		"001_ok.sql":    {Data: []byte("BEGIN;\nCREATE TABLE ok_t (id int);\nCOMMIT;\n")},
		"002_bad.sql":   {Data: []byte("BEGIN;\nCREATE TABLE bad_t (id int);\nINSERT INTO nope VALUES (1);\nCOMMIT;\n")},
		"003_after.sql": {Data: []byte("CREATE TABLE after_t (id int);")},
	}
	applied, err := migrate.Run(ctx, pool, fsys, t.Logf)
	if err == nil || !strings.Contains(err.Error(), "002_bad.sql") {
		t.Fatalf("want error naming 002_bad.sql, got %v", err)
	}
	if len(applied) != 1 || applied[0] != "001_ok" {
		t.Fatalf("applied %v", applied)
	}
	var recordedN, badTable, afterTable int
	pool.QueryRow(ctx, "SELECT COUNT(*) FROM schema_migrations").Scan(&recordedN)
	pool.QueryRow(ctx, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=current_schema() AND table_name='bad_t'").Scan(&badTable)
	pool.QueryRow(ctx, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=current_schema() AND table_name='after_t'").Scan(&afterTable)
	if recordedN != 1 || badTable != 0 || afterTable != 0 {
		t.Fatalf("recorded=%d bad_t=%d after_t=%d", recordedN, badTable, afterTable)
	}
}

func TestConcurrentRunners(t *testing.T) {
	ctx := context.Background()
	pool := testdb.NewEmpty(t)
	// Not idempotent on purpose: a second application would fail.
	fsys := fstest.MapFS{
		"001_a.sql": {Data: []byte("CREATE TABLE a_t (id int);\nINSERT INTO a_t VALUES (1);")},
		"002_b.sql": {Data: []byte("CREATE TABLE b_t (id int);")},
	}
	var wg sync.WaitGroup
	results := make([][]string, 4)
	errs := make([]error, 4)
	for i := range results {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			results[i], errs[i] = migrate.Run(ctx, pool, fsys, nil)
		}(i)
	}
	wg.Wait()
	total := 0
	for i := range results {
		if errs[i] != nil {
			t.Fatalf("runner %d: %v", i, errs[i])
		}
		total += len(results[i])
	}
	if total != 2 {
		t.Fatalf("files applied %d times in total, want 2", total)
	}
	var rows int
	pool.QueryRow(ctx, "SELECT COUNT(*) FROM a_t").Scan(&rows)
	if rows != 1 {
		t.Fatalf("a_t rows %d", rows)
	}
}

// Upgrading a database that holds legacy games: 007 marks the invented and
// winner-only scores as not recorded and leaves real ones alone.
func TestGameScoresBackfill(t *testing.T) {
	ctx := context.Background()
	pool := testdb.NewEmpty(t)

	// Only 001-006, as the live database had them.
	old := fstest.MapFS{}
	for _, v := range versions[:6] {
		b, err := fs.ReadFile(migrations.FS, v+".sql")
		if err != nil {
			t.Fatal(err)
		}
		old[v+".sql"] = &fstest.MapFile{Data: b}
	}
	if applied, err := migrate.Run(ctx, pool, old, t.Logf); err != nil || len(applied) != 6 {
		t.Fatalf("apply 001-006: %v %v", applied, err)
	}

	mustExec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	insertID := func(sql string, args ...any) int {
		t.Helper()
		var id int
		if err := pool.QueryRow(ctx, sql+" RETURNING id", args...).Scan(&id); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
		return id
	}
	var players []int
	for _, n := range []string{"a", "b", "c", "d"} {
		players = append(players, insertID(`INSERT INTO players (name) VALUES ($1)`, n))
	}
	addGame := func(gameType string, tournamentID *int, teamPlayers [2][]int, scores [2]int) int {
		t.Helper()
		id := insertID(`INSERT INTO games (game_type, tournament_id) VALUES ($1, $2)`, gameType, tournamentID)
		for team, ps := range teamPlayers {
			for _, p := range ps {
				mustExec(`INSERT INTO game_participants (game_id, player_id, team, score, rating_before, rating_after)
					VALUES ($1, $2, $3, $4, 1500, 1500)`, id, p, team+1, scores[team])
			}
		}
		return id
	}

	// 1. Standalone game with the invented 10-0.
	standalone := addGame("singles", nil, [2][]int{{players[0]}, {players[1]}}, [2]int{10, 0})

	// 2 and 3. Knockout games, one with real scores and one winner-only.
	cup := insertID(`INSERT INTO tournaments (name, game_type, format, stage) VALUES ('cup','singles','knockout','knockout')`)
	var entrants []int
	for i, p := range players {
		e := insertID(`INSERT INTO tournament_entrants (tournament_id, seed) VALUES ($1, $2)`, cup, i+1)
		mustExec(`INSERT INTO tournament_entrant_players (entrant_id, tournament_id, player_id) VALUES ($1, $2, $3)`, e, cup, p)
		entrants = append(entrants, e)
	}
	realGame := addGame("singles", &cup, [2][]int{{players[0]}, {players[1]}}, [2]int{10, 6})
	mustExec(`INSERT INTO tournament_matches (tournament_id, stage, round, slot, entrant_a, entrant_b, winner, game_id, score_recorded)
		VALUES ($1, 'knockout', 1, 0, $2, $3, $2, $4, TRUE)`, cup, entrants[0], entrants[1], realGame)
	fakeGame := addGame("singles", &cup, [2][]int{{players[2]}, {players[3]}}, [2]int{10, 0})
	mustExec(`INSERT INTO tournament_matches (tournament_id, stage, round, slot, entrant_a, entrant_b, winner, game_id, score_recorded)
		VALUES ($1, 'knockout', 1, 1, $2, $3, $2, $4, FALSE)`, cup, entrants[2], entrants[3], fakeGame)

	// 4. Rotating partners game: always had real scores.
	mex := insertID(`INSERT INTO tournaments (name, game_type, format, stage, rounds) VALUES ('mex','doubles','rotating_partners','rotating', 3)`)
	for i, p := range players {
		mustExec(`INSERT INTO tournament_roster (tournament_id, player_id, seed) VALUES ($1, $2, $3)`, mex, p, i+1)
	}
	rotGame := addGame("doubles", &mex, [2][]int{{players[0], players[1]}, {players[2], players[3]}}, [2]int{10, 7})
	mustExec(`INSERT INTO tournament_rotating_matches (tournament_id, round, court, a1, a2, b1, b2, game_id)
		VALUES ($1, 1, 0, $2, $3, $4, $5, $6)`, mex, players[0], players[1], players[2], players[3], rotGame)

	applied, err := migrate.Run(ctx, pool, migrations.FS, t.Logf)
	if err != nil || len(applied) != 2 || applied[0] != "007_game_scores" {
		t.Fatalf("apply 007: %v %v", applied, err)
	}

	for _, c := range []struct {
		name string
		id   int
		want bool
	}{
		{"standalone invented 10-0", standalone, false},
		{"tournament game with real scores", realGame, true},
		{"tournament game, winner only", fakeGame, false},
		{"rotating partners game", rotGame, true},
	} {
		var got bool
		if err := pool.QueryRow(ctx, `SELECT score_recorded FROM games WHERE id = $1`, c.id).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != c.want {
			t.Errorf("%s: score_recorded = %v, want %v", c.name, got, c.want)
		}
	}

	// New games default to recorded.
	var def bool
	pool.QueryRow(ctx, `INSERT INTO games (game_type) VALUES ('singles') RETURNING score_recorded`).Scan(&def)
	if !def {
		t.Error("new game defaults to score_recorded = false")
	}
}

// 008 adds tournaments.seeding: existing rows read 'rating' and only
// 'rating' or 'manual' are accepted.
func TestTournamentSeedingDefault(t *testing.T) {
	ctx := context.Background()
	pool := testdb.NewEmpty(t)

	old := fstest.MapFS{}
	for _, v := range versions[:7] {
		b, err := fs.ReadFile(migrations.FS, v+".sql")
		if err != nil {
			t.Fatal(err)
		}
		old[v+".sql"] = &fstest.MapFile{Data: b}
	}
	if _, err := migrate.Run(ctx, pool, old, t.Logf); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO tournaments (name, game_type, format, stage, rounds)
		VALUES ('old','doubles','rotating_partners','rotating',3)`); err != nil {
		t.Fatal(err)
	}
	if applied, err := migrate.Run(ctx, pool, migrations.FS, t.Logf); err != nil || len(applied) != 1 || applied[0] != "008_tournament_seeding" {
		t.Fatalf("apply 008: %v %v", applied, err)
	}
	var seeding string
	if err := pool.QueryRow(ctx, `SELECT seeding FROM tournaments WHERE name = 'old'`).Scan(&seeding); err != nil || seeding != "rating" {
		t.Fatalf("existing row seeding = %q, %v", seeding, err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO tournaments (name, game_type, format, stage, rounds, seeding)
		VALUES ('m','doubles','rotating_partners','rotating',3,'manual')`); err != nil {
		t.Fatalf("manual rejected: %v", err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO tournaments (name, game_type, format, stage, rounds, seeding)
		VALUES ('x','doubles','rotating_partners','rotating',3,'random')`); err == nil {
		t.Fatal("seeding 'random' accepted")
	}
}
