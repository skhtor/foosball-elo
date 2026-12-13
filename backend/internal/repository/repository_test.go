package repository_test

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/sassoonkuyumcian/foosball-elo/internal/elo"
	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
	"github.com/sassoonkuyumcian/foosball-elo/internal/testdb"
)

func setup(t *testing.T) (*repository.Repository, context.Context) {
	t.Helper()
	return repository.New(testdb.New(t)), context.Background()
}

func addPlayers(t *testing.T, repo *repository.Repository, n int) []int {
	t.Helper()
	ids := make([]int, n)
	for i := range ids {
		p, err := repo.CreatePlayer(context.Background(), fmt.Sprintf("P%d", i+1))
		if err != nil {
			t.Fatalf("create player: %v", err)
		}
		ids[i] = p.ID
	}
	return ids
}

func singles(a, b, scoreA, scoreB int) models.CreateGameRequest {
	return models.CreateGameRequest{GameType: "singles", Teams: []models.CreateGameTeam{
		{PlayerIDs: []int{a}, Score: &scoreA}, {PlayerIDs: []int{b}, Score: &scoreB},
	}}
}

func doubles(a, b, c, d, scoreAB, scoreCD int) models.CreateGameRequest {
	return models.CreateGameRequest{GameType: "doubles", Teams: []models.CreateGameTeam{
		{PlayerIDs: []int{a, b}, Score: &scoreAB}, {PlayerIDs: []int{c, d}, Score: &scoreCD},
	}}
}

func mustCreate(t *testing.T, repo *repository.Repository, req models.CreateGameRequest) *models.Game {
	t.Helper()
	g, err := repo.CreateGame(context.Background(), req)
	if err != nil {
		t.Fatalf("create game: %v", err)
	}
	return g
}

func rating(t *testing.T, repo *repository.Repository, id int) int {
	t.Helper()
	p, err := repo.GetPlayerByID(context.Background(), id)
	if err != nil {
		t.Fatalf("get player %d: %v", id, err)
	}
	return p.Rating
}

// expectedRatings replays the given games independently of the repository.
func expectedRatings(games []elo.Game) map[int]int { return elo.Replay(games).Ratings }

func TestCreateGameUpdatesRatingsAndRecord(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 2)

	g := mustCreate(t, repo, singles(ids[0], ids[1], 10, 4))
	if len(g.Players) != 2 || g.Players[0].RatingAfter != 1524 || g.Players[1].RatingAfter != 1476 {
		t.Fatalf("game result = %+v", g.Players)
	}

	board, err := repo.GetLeaderboard(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if board[0].ID != ids[0] || board[0].Rating != 1524 || board[0].Wins != 1 || board[0].Losses != 0 || board[0].GamesPlayed != 1 {
		t.Fatalf("leader = %+v", board[0])
	}
	if board[1].Wins != 0 || board[1].Losses != 1 {
		t.Fatalf("second = %+v", board[1])
	}
}

// Regression: the old UpdateGame never changed players.rating.
func TestEditGameChangesRatings(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 2)
	g := mustCreate(t, repo, singles(ids[0], ids[1], 10, 0))

	if err := repo.UpdateGame(ctx, g.ID, intp(0), intp(10)); err != nil {
		t.Fatalf("update: %v", err)
	}
	if got := rating(t, repo, ids[0]); got != 1476 {
		t.Fatalf("player 1 rating after flip = %d, want 1476", got)
	}
	if got := rating(t, repo, ids[1]); got != 1524 {
		t.Fatalf("player 2 rating after flip = %d, want 1524", got)
	}
}

// Regression: the old DeleteGame reset players to rating_before and lost later games.
func TestDeleteMiddleGameKeepsLaterGames(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 4)
	mustCreate(t, repo, singles(ids[0], ids[1], 10, 0))
	middle := mustCreate(t, repo, singles(ids[0], ids[2], 10, 0))
	mustCreate(t, repo, singles(ids[0], ids[3], 10, 0))

	if err := repo.DeleteGame(ctx, middle.ID); err != nil {
		t.Fatalf("delete: %v", err)
	}

	want := expectedRatings([]elo.Game{
		{ID: 1, Participants: []elo.Participant{{PlayerID: ids[0], Team: 1, Score: 10}, {PlayerID: ids[1], Team: 2, Score: 0}}},
		{ID: 3, Participants: []elo.Participant{{PlayerID: ids[0], Team: 1, Score: 10}, {PlayerID: ids[3], Team: 2, Score: 0}}},
	})
	for _, id := range []int{ids[0], ids[1], ids[3]} {
		if got := rating(t, repo, id); got != want[id] {
			t.Fatalf("player %d rating = %d, want %d", id, got, want[id])
		}
	}
	// The player whose only game was deleted goes back to the start.
	if got := rating(t, repo, ids[2]); got != elo.InitialRating {
		t.Fatalf("player 3 rating = %d, want %d", got, elo.InitialRating)
	}
	p, _ := repo.GetPlayerByID(ctx, ids[0])
	if p.GamesPlayed != 2 {
		t.Fatalf("player 1 games played = %d, want 2", p.GamesPlayed)
	}
}

// Regression: invalid input used to panic or return a 500.
func TestCreateGameValidation(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 4)

	tests := []struct {
		name string
		req  models.CreateGameRequest
	}{
		{"unknown player", singles(ids[0], 9999, 10, 0)},
		{"same player both teams", singles(ids[0], ids[0], 10, 0)},
		{"tie", singles(ids[0], ids[1], 5, 5)},
		{"negative score", singles(ids[0], ids[1], 10, -1)},
		{"doubles with one player a side", models.CreateGameRequest{GameType: "doubles", Teams: []models.CreateGameTeam{
			{PlayerIDs: []int{ids[0]}, Score: intp(10)}, {PlayerIDs: []int{ids[1]}, Score: intp(0)}}}},
		{"singles with two players a side", models.CreateGameRequest{GameType: "singles", Teams: []models.CreateGameTeam{
			{PlayerIDs: []int{ids[0], ids[1]}, Score: intp(10)}, {PlayerIDs: []int{ids[2], ids[3]}, Score: intp(0)}}}},
		{"partner on the other team", doubles(ids[0], ids[1], ids[1], ids[2], 10, 0)},
		{"bad type", models.CreateGameRequest{GameType: "triples", Teams: singles(ids[0], ids[1], 10, 0).Teams}},
		{"one team", models.CreateGameRequest{GameType: "singles", Teams: []models.CreateGameTeam{{PlayerIDs: []int{ids[0]}, Score: intp(10)}}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := repo.CreateGame(ctx, tt.req)
			if !errors.Is(err, repository.ErrInvalid) {
				t.Fatalf("err = %v, want ErrInvalid", err)
			}
		})
	}

	games, err := repo.ListGames(ctx, repository.ListGamesOptions{Limit: 10})
	if err != nil || len(games) != 0 {
		t.Fatalf("games after rejected input = %d (err %v), want 0", len(games), err)
	}
}

func TestNotFoundErrors(t *testing.T) {
	repo, ctx := setup(t)
	if err := repo.UpdateGame(ctx, 99, intp(10), intp(0)); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("update err = %v", err)
	}
	if err := repo.DeleteGame(ctx, 99); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("delete err = %v", err)
	}
	if _, err := repo.GetPlayerByID(ctx, 99); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("get player err = %v", err)
	}
	if err := repo.UpdatePlayer(ctx, 99, "x"); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("update player err = %v", err)
	}
	if err := repo.SetArchived(ctx, 99, true); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("archive err = %v", err)
	}
}

func TestUpdateGameRejectsTie(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 2)
	g := mustCreate(t, repo, singles(ids[0], ids[1], 10, 0))
	if err := repo.UpdateGame(ctx, g.ID, intp(7), intp(7)); !errors.Is(err, repository.ErrInvalid) {
		t.Fatalf("err = %v, want ErrInvalid", err)
	}
}

// Regression: concurrent games sharing a player used to lose updates.
func TestConcurrentGamesSharingAPlayerStayConsistent(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 9) // ids[0] plays everyone else

	var wg sync.WaitGroup
	errs := make(chan error, 8)
	for i := 1; i < 9; i++ {
		wg.Add(1)
		go func(opp int) {
			defer wg.Done()
			if _, err := repo.CreateGame(ctx, singles(ids[0], opp, 10, 3)); err != nil {
				errs <- err
			}
		}(ids[i])
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatalf("concurrent create: %v", err)
	}

	p, err := repo.GetPlayerByID(ctx, ids[0])
	if err != nil {
		t.Fatal(err)
	}
	if p.GamesPlayed != 8 {
		t.Fatalf("games played = %d, want 8 (an update was lost)", p.GamesPlayed)
	}

	// Final state must equal a fresh replay of whatever order the games landed in.
	games, err := repo.ListGames(ctx, repository.ListGamesOptions{Limit: 50})
	if err != nil {
		t.Fatal(err)
	}
	var ordered []elo.Game
	for i := len(games) - 1; i >= 0; i-- { // oldest first
		g := elo.Game{ID: games[i].ID}
		for _, gp := range games[i].Players {
			g.Participants = append(g.Participants, elo.Participant{PlayerID: gp.PlayerID, Team: gp.Team, Score: gp.Score})
		}
		ordered = append(ordered, g)
	}
	want := expectedRatings(ordered)
	for id, w := range want {
		if got := rating(t, repo, id); got != w {
			t.Fatalf("player %d rating = %d, want %d", id, got, w)
		}
	}
}

func TestArchiveHidesPlayerButKeepsHistory(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 2)
	mustCreate(t, repo, singles(ids[0], ids[1], 10, 0))

	if err := repo.SetArchived(ctx, ids[1], true); err != nil {
		t.Fatal(err)
	}
	board, _ := repo.GetLeaderboard(ctx)
	if len(board) != 1 || board[0].ID != ids[0] {
		t.Fatalf("leaderboard = %+v", board)
	}
	all, _ := repo.ListPlayers(ctx, true)
	if len(all) != 2 {
		t.Fatalf("players including archived = %d, want 2", len(all))
	}

	// The archived player still counts in replay, so the winner keeps their rating.
	if got := rating(t, repo, ids[0]); got != 1524 {
		t.Fatalf("winner rating = %d, want 1524", got)
	}
	// New games cannot include an archived player.
	if _, err := repo.CreateGame(ctx, singles(ids[0], ids[1], 10, 0)); !errors.Is(err, repository.ErrInvalid) {
		t.Fatalf("err = %v, want ErrInvalid", err)
	}
	if err := repo.SetArchived(ctx, ids[1], false); err != nil {
		t.Fatal(err)
	}
	board, _ = repo.GetLeaderboard(ctx)
	if len(board) != 2 {
		t.Fatalf("leaderboard after restore = %d, want 2", len(board))
	}
}

func TestDeletePlayerOnlyWithoutGames(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 3)
	mustCreate(t, repo, singles(ids[0], ids[1], 10, 0))

	if err := repo.DeletePlayer(ctx, ids[0]); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("delete player with games: err = %v, want ErrConflict", err)
	}
	if err := repo.DeletePlayer(ctx, ids[2]); err != nil {
		t.Fatalf("delete player without games: %v", err)
	}
	if err := repo.DeletePlayer(ctx, ids[2]); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("second delete: err = %v, want ErrNotFound", err)
	}
	// The remaining player's rating is untouched by the failed delete.
	if got := rating(t, repo, ids[1]); got != 1476 {
		t.Fatalf("rating = %d, want 1476", got)
	}
}

func TestWinsPlusLossesEqualsGamesPlayed(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 4)
	mustCreate(t, repo, singles(ids[0], ids[1], 10, 2))
	mustCreate(t, repo, doubles(ids[0], ids[1], ids[2], ids[3], 3, 10))
	mustCreate(t, repo, singles(ids[2], ids[0], 10, 9))
	mustCreate(t, repo, singles(ids[3], ids[1], 1, 10))

	board, err := repo.ListPlayers(ctx, true)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range board {
		if e.Wins+e.Losses != e.GamesPlayed {
			t.Fatalf("%s: wins %d + losses %d != games played %d", e.Name, e.Wins, e.Losses, e.GamesPlayed)
		}
	}
}

func TestListGamesPagesWithCursorAndFilter(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 3)
	base := time.Now().Add(-time.Hour).UTC()
	var created []*models.Game
	for i := 0; i < 5; i++ {
		req := singles(ids[0], ids[1], 10, 0)
		if i == 4 {
			req = singles(ids[1], ids[2], 10, 0)
		}
		at := base.Add(time.Duration(i) * time.Minute)
		req.PlayedAt = &at
		created = append(created, mustCreate(t, repo, req))
	}

	var seen []int
	var cursor *models.Game
	for pages := 0; pages < 10; pages++ {
		opts := repository.ListGamesOptions{Limit: 2}
		if cursor != nil {
			opts.BeforePlayedAt = &cursor.PlayedAt
			opts.BeforeID = cursor.ID
		}
		page, err := repo.ListGames(ctx, opts)
		if err != nil {
			t.Fatal(err)
		}
		if len(page) == 0 {
			break
		}
		for i := range page {
			seen = append(seen, page[i].ID)
		}
		cursor = &page[len(page)-1]
	}
	if len(seen) != 5 {
		t.Fatalf("paged %d games, want 5: %v", len(seen), seen)
	}
	for i := 0; i < 5; i++ {
		if seen[i] != created[4-i].ID {
			t.Fatalf("order = %v, want newest first", seen)
		}
	}

	filtered, err := repo.ListGames(ctx, repository.ListGamesOptions{Limit: 10, PlayerID: ids[2]})
	if err != nil || len(filtered) != 1 {
		t.Fatalf("games for player 3 = %d (err %v), want 1", len(filtered), err)
	}
}

func TestPlayedAtPlacesLateEntryInHistory(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 3)

	// Entered second, but played first.
	mustCreate(t, repo, singles(ids[0], ids[1], 10, 0))
	earlier := time.Now().Add(-48 * time.Hour)
	late := singles(ids[1], ids[2], 10, 0)
	late.PlayedAt = &earlier
	mustCreate(t, repo, late)

	// Replay order is by played_at, so player 2 beat player 3 before losing to player 1.
	want := expectedRatings([]elo.Game{
		{ID: 2, Participants: []elo.Participant{{PlayerID: ids[1], Team: 1, Score: 10}, {PlayerID: ids[2], Team: 2, Score: 0}}},
		{ID: 1, Participants: []elo.Participant{{PlayerID: ids[0], Team: 1, Score: 10}, {PlayerID: ids[1], Team: 2, Score: 0}}},
	})
	for _, id := range ids {
		if got := rating(t, repo, id); got != want[id] {
			t.Fatalf("player %d rating = %d, want %d", id, got, want[id])
		}
	}
	games, _ := repo.ListGames(ctx, repository.ListGamesOptions{Limit: 10})
	if games[0].PlayedAt.Before(games[1].PlayedAt) {
		t.Fatalf("history not newest first: %v, %v", games[0].PlayedAt, games[1].PlayedAt)
	}
}

func TestReplayAllRepairsDriftedRatings(t *testing.T) {
	pool := testdb.New(t)
	repo, ctx := repository.New(pool), context.Background()
	ids := addPlayers(t, repo, 3)
	mustCreate(t, repo, singles(ids[0], ids[1], 10, 0))

	// Simulate the old bugs: a rating that no longer matches history, and a
	// player with no games holding a non-default rating.
	if _, err := pool.Exec(ctx, `UPDATE players SET rating = 1700 WHERE id = ANY($1)`, []int{ids[0], ids[2]}); err != nil {
		t.Fatal(err)
	}

	if err := repo.ReplayAll(ctx); err != nil {
		t.Fatalf("replay: %v", err)
	}
	if got := rating(t, repo, ids[0]); got != 1524 {
		t.Fatalf("player 1 = %d, want 1524", got)
	}
	if got := rating(t, repo, ids[2]); got != elo.InitialRating {
		t.Fatalf("player with no games = %d, want %d", got, elo.InitialRating)
	}
}

// Regression: a doubles partner must not appear as an opponent.
func TestHeadToHeadExcludesPartner(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 4)
	mustCreate(t, repo, doubles(ids[0], ids[1], ids[2], ids[3], 10, 4))

	h2h, err := repo.GetPlayerHeadToHead(ctx, ids[0])
	if err != nil {
		t.Fatal(err)
	}
	if len(h2h) != 2 {
		t.Fatalf("opponents = %+v, want 2 (not the partner)", h2h)
	}
	for _, o := range h2h {
		if o.OpponentID == ids[1] {
			t.Fatalf("partner listed as opponent: %+v", o)
		}
		if o.Wins != 1 || o.LastResult != "win" {
			t.Fatalf("record vs %s = %+v", o.OpponentName, o)
		}
	}

	recent, err := repo.GetPlayerRecentGames(ctx, ids[0])
	if err != nil || len(recent) != 1 {
		t.Fatalf("recent = %+v (err %v)", recent, err)
	}
	if recent[0].Opponent != "P3, P4" || !recent[0].Won {
		t.Fatalf("recent game = %+v", recent[0])
	}
}

func TestPlayerStatsFromScores(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 2)
	mustCreate(t, repo, singles(ids[0], ids[1], 10, 0))
	mustCreate(t, repo, singles(ids[0], ids[1], 10, 0))
	mustCreate(t, repo, singles(ids[1], ids[0], 10, 0))

	stats, err := repo.GetPlayerStats(ctx, ids[0])
	if err != nil {
		t.Fatal(err)
	}
	if stats.TotalGames != 3 || stats.WinRate < 0.66 || stats.WinRate > 0.67 {
		t.Fatalf("stats = %+v", stats)
	}
	if stats.CurrentStreak != -1 || stats.LongestWinStreak != 2 {
		t.Fatalf("streaks = %+v", stats)
	}
}

func TestCreatePlayerValidatesName(t *testing.T) {
	repo, ctx := setup(t)
	if _, err := repo.CreatePlayer(ctx, "   "); !errors.Is(err, repository.ErrInvalid) {
		t.Fatalf("blank name err = %v", err)
	}
	long := make([]byte, 101)
	for i := range long {
		long[i] = 'a'
	}
	if _, err := repo.CreatePlayer(ctx, string(long)); !errors.Is(err, repository.ErrInvalid) {
		t.Fatalf("long name err = %v", err)
	}
	p, err := repo.CreatePlayer(ctx, "  Alice ")
	if err != nil || p.Name != "Alice" {
		t.Fatalf("player = %+v (err %v)", p, err)
	}
}

func TestGameScoreRecordedFlag(t *testing.T) {
	pool := testdb.New(t)
	repo, ctx := repository.New(pool), context.Background()
	ids := addPlayers(t, repo, 2)

	g := mustCreate(t, repo, singles(ids[0], ids[1], 10, 4))
	if !g.ScoreRecorded {
		t.Fatal("created game: score_recorded = false, want true")
	}

	// A legacy row (flag false) becomes true once its score is edited.
	if _, err := pool.Exec(ctx, `UPDATE games SET score_recorded = FALSE WHERE id = $1`, g.ID); err != nil {
		t.Fatal(err)
	}
	if err := repo.UpdateGame(ctx, g.ID, intp(7), intp(10)); err != nil {
		t.Fatal(err)
	}
	games, err := repo.ListGames(ctx, repository.ListGamesOptions{Limit: 10})
	if err != nil || len(games) != 1 || !games[0].ScoreRecorded {
		t.Fatalf("after update: %+v %v", games, err)
	}
	// Updating a game that is already true keeps it true.
	if err := repo.UpdateGame(ctx, g.ID, intp(10), intp(1)); err != nil {
		t.Fatal(err)
	}
	games, _ = repo.ListGames(ctx, repository.ListGamesOptions{Limit: 10})
	if !games[0].ScoreRecorded {
		t.Fatal("score_recorded dropped to false")
	}
}

func TestUpdateGameRequiresBothScores(t *testing.T) {
	repo, ctx := setup(t)
	ids := addPlayers(t, repo, 2)
	g := mustCreate(t, repo, singles(ids[0], ids[1], 10, 4))
	for name, args := range map[string][2]*int{
		"missing team 1": {nil, intp(3)},
		"missing team 2": {intp(3), nil},
		"both missing":   {nil, nil},
	} {
		if err := repo.UpdateGame(ctx, g.ID, args[0], args[1]); !errors.Is(err, repository.ErrInvalid) {
			t.Fatalf("%s: err = %v, want ErrInvalid", name, err)
		}
	}
}
