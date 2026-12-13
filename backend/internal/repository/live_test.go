package repository_test

import (
	"context"
	"errors"
	"sync"
	"testing"

	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
)

func TestLiveScoreAndResultClearsIt(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "KO", GameType: "singles", Format: "knockout", Teams: singlesTeams(p)})
	sf1 := d.NextMatchIDs[0]
	v := d.Version

	tap := func(team string, delta int) {
		t.Helper()
		var err error
		d, err = repo.LiveScore(ctx, d.ID, repository.KindMatch, sf1, models.LiveScoreRequest{Team: team, Delta: delta})
		if err != nil {
			t.Fatalf("tap %s %d: %v", team, delta, err)
		}
	}
	tap("a", 1)
	tap("a", 1)
	tap("b", 1)
	tap("b", -1)
	tap("b", -1) // never below 0
	if m := matchByID(t, d, sf1); m.LiveScoreA != 2 || m.LiveScoreB != 0 {
		t.Fatalf("live = %d-%d, want 2-0", m.LiveScoreA, m.LiveScoreB)
	}
	if d.Version != v+5 {
		t.Fatalf("version = %d, want %d (one bump per tap)", d.Version, v+5)
	}
	for _, bad := range []models.LiveScoreRequest{{Team: "c", Delta: 1}, {Team: "a", Delta: 2}, {Team: "a"}} {
		if _, err := repo.LiveScore(ctx, d.ID, repository.KindMatch, sf1, bad); !errors.Is(err, repository.ErrInvalid) {
			t.Fatalf("%+v: err = %v, want invalid", bad, err)
		}
	}
	// The final is waiting for both semifinals.
	final := matchByLabel(t, d, "Final").ID
	if _, err := repo.LiveScore(ctx, d.ID, repository.KindMatch, final, models.LiveScoreRequest{Team: "a", Delta: 1}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("tap unready final: err = %v, want conflict", err)
	}
	ratingBefore := rating(t, repo, p[0])
	if countGames(t, repo) != 0 {
		t.Fatal("taps must not create games")
	}

	d = record(t, repo, d, sf1, true)
	if m := matchByID(t, d, sf1); m.LiveScoreA != 0 || m.LiveScoreB != 0 {
		t.Fatalf("after result: live %d-%d", m.LiveScoreA, m.LiveScoreB)
	}
	if _, err := repo.LiveScore(ctx, d.ID, repository.KindMatch, sf1, models.LiveScoreRequest{Team: "a", Delta: 1}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("tap after result: err = %v, want conflict", err)
	}
	if rating(t, repo, p[0]) == ratingBefore || countGames(t, repo) != 1 {
		t.Fatal("the result should be the only game and change ratings")
	}
}

func TestLiveScoreConcurrentTapsAllCount(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "KO", GameType: "singles", Format: "knockout", Teams: singlesTeams(p)})
	sf1 := d.NextMatchIDs[0]

	// Two phones tapping at once: every tap lands.
	var wg sync.WaitGroup
	errs := make(chan error, 20)
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			team := "a"
			if i%2 == 1 {
				team = "b"
			}
			_, err := repo.LiveScore(context.Background(), d.ID, repository.KindMatch, sf1, models.LiveScoreRequest{Team: team, Delta: 1})
			errs <- err
		}(i)
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	d, _ = repo.GetTournament(ctx, d.ID)
	if m := matchByID(t, d, sf1); m.LiveScoreA != 10 || m.LiveScoreB != 10 {
		t.Fatalf("live = %d-%d, want 10-10", m.LiveScoreA, m.LiveScoreB)
	}
}

func TestRotatingLiveScore(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 4)
	d := createTournament(t, repo, rotatingReq(p, 2, nil))
	g := d.NextRotatingMatchIDs[0]

	d, err := repo.LiveScore(ctx, d.ID, repository.KindRotating, g, models.LiveScoreRequest{Team: "b", Delta: 1})
	if err != nil {
		t.Fatal(err)
	}
	if m := rotatingByID(t, d, g); m.LiveScoreB != 1 {
		t.Fatalf("rotating live = %d-%d", m.LiveScoreA, m.LiveScoreB)
	}
	// Wrong kind for the id.
	if _, err := repo.LiveScore(ctx, d.ID, repository.KindMatch, g, models.LiveScoreRequest{Team: "a", Delta: 1}); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("match kind on a rotating game: err = %v, want not found", err)
	}

	d, err = repo.RecordRotatingResult(ctx, d.ID, g, models.RotatingResultRequest{ScoreA: intp(10), ScoreB: intp(4)})
	if err != nil {
		t.Fatal(err)
	}
	if m := rotatingByID(t, d, g); m.LiveScoreB != 0 {
		t.Fatalf("after result: %+v", m)
	}
	next := d.NextRotatingMatchIDs[0]
	if _, err := repo.LiveScore(ctx, d.ID, repository.KindRotating, next, models.LiveScoreRequest{Team: "a", Delta: 1}); err != nil {
		t.Fatal(err)
	}
	// Undo clears the undone game's tally too.
	change, err := repo.UndoRotatingResult(ctx, d.ID, g, repository.ResultOptions{Confirm: true})
	if err != nil {
		t.Fatal(err)
	}
	if m := rotatingByID(t, change.Tournament, g); m.LiveScoreA != 0 || m.LiveScoreB != 0 {
		t.Fatalf("after undo: %+v", m)
	}
	if _, err := repo.SetTournamentArchived(ctx, d.ID, true); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.LiveScore(ctx, d.ID, repository.KindRotating, g, models.LiveScoreRequest{Team: "a", Delta: 1}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("tap on archived: err = %v, want conflict", err)
	}
}
