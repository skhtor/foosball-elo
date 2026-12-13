package repository_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/sassoonkuyumcian/foosball-elo/internal/models"
	"github.com/sassoonkuyumcian/foosball-elo/internal/repository"
)

// fakeClock is a settable API clock. Tests in this file don't run in
// parallel, so swapping the package clock is safe.
type fakeClock struct{ t time.Time }

func (c *fakeClock) now() time.Time          { return c.t }
func (c *fakeClock) advance(d time.Duration) { c.t = c.t.Add(d) }

func useFakeClock(t *testing.T) *fakeClock {
	t.Helper()
	c := &fakeClock{t: time.Date(2026, 12, 13, 20, 0, 0, 0, time.UTC)}
	t.Cleanup(repository.SetNow(c.now))
	return c
}

func clockAction(t *testing.T, repo *repository.Repository, d *models.TournamentDetail, kind repository.MatchKind, id int, action string) *models.TournamentDetail {
	t.Helper()
	out, err := repo.Clock(context.Background(), d.ID, kind, id, models.ClockRequest{Action: action})
	if err != nil {
		t.Fatalf("%s: %v", action, err)
	}
	return out
}

func TestGameMinutesOnCreateAndChange(t *testing.T) {
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "KO", GameType: "singles", Format: "knockout", Teams: singlesTeams(p), GameMinutes: intp(5)})
	if d.GameMinutes == nil || *d.GameMinutes != 5 || d.ServerTime.IsZero() {
		t.Fatalf("game minutes = %v, server time %v", d.GameMinutes, d.ServerTime)
	}
	r := createTournament(t, repo, rotatingReq(p, 2, nil))
	if r.GameMinutes != nil {
		t.Fatalf("rotating without limit = %v", r.GameMinutes)
	}
	req := rotatingReq(p, 2, nil)
	req.GameMinutes = intp(61)
	if _, err := repo.CreateTournament(ctx, req); !errors.Is(err, repository.ErrInvalid) {
		t.Fatalf("61 minutes: err = %v, want invalid", err)
	}

	d, err := repo.SetGameMinutes(ctx, d.ID, models.SetGameMinutesRequest{Minutes: intp(7)})
	if err != nil || *d.GameMinutes != 7 {
		t.Fatalf("set 7 = %v, %v", d.GameMinutes, err)
	}
	d, err = repo.SetGameMinutes(ctx, d.ID, models.SetGameMinutesRequest{})
	if err != nil || d.GameMinutes != nil {
		t.Fatalf("clear = %v, %v", d.GameMinutes, err)
	}
	if _, err := repo.SetGameMinutes(ctx, d.ID, models.SetGameMinutesRequest{Minutes: intp(0)}); !errors.Is(err, repository.ErrInvalid) {
		t.Fatalf("0 minutes: err = %v, want invalid", err)
	}
}

func TestClockStartPauseResumeReset(t *testing.T) {
	c := useFakeClock(t)
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "KO", GameType: "singles", Format: "knockout", Teams: singlesTeams(p), GameMinutes: intp(5)})
	sf1 := d.NextMatchIDs[0]
	v := d.Version

	if m := matchByID(t, d, sf1); m.Clock != nil {
		t.Fatalf("new match clock = %+v", m.Clock)
	}
	for _, a := range []string{"pause", "resume"} {
		if _, err := repo.Clock(ctx, d.ID, repository.KindMatch, sf1, models.ClockRequest{Action: a}); !errors.Is(err, repository.ErrConflict) {
			t.Fatalf("%s before start: err = %v, want conflict", a, err)
		}
	}

	d = clockAction(t, repo, d, repository.KindMatch, sf1, "start")
	if d.Version != v+1 {
		t.Fatalf("version = %d, want %d", d.Version, v+1)
	}
	c.advance(90 * time.Second)
	d, _ = repo.GetTournament(ctx, d.ID)
	if m := matchByID(t, d, sf1); m.Clock == nil || !m.Clock.Running || m.Clock.ElapsedMS != 90_000 {
		t.Fatalf("after 90s = %+v", m.Clock)
	}
	if _, err := repo.Clock(ctx, d.ID, repository.KindMatch, sf1, models.ClockRequest{Action: "start"}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("start twice: err = %v, want conflict", err)
	}

	d = clockAction(t, repo, d, repository.KindMatch, sf1, "pause")
	c.advance(30 * time.Second) // the ball rolled away
	d, _ = repo.GetTournament(ctx, d.ID)
	if m := matchByID(t, d, sf1); m.Clock.Running || m.Clock.ElapsedMS != 90_000 || m.Clock.PausedAt == nil {
		t.Fatalf("while paused = %+v", m.Clock)
	}
	if _, err := repo.Clock(ctx, d.ID, repository.KindMatch, sf1, models.ClockRequest{Action: "pause"}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("pause twice: err = %v, want conflict", err)
	}

	d = clockAction(t, repo, d, repository.KindMatch, sf1, "resume")
	c.advance(10 * time.Second)
	d, _ = repo.GetTournament(ctx, d.ID)
	if m := matchByID(t, d, sf1); !m.Clock.Running || m.Clock.ElapsedMS != 100_000 || m.Clock.PausedMS != 30_000 {
		t.Fatalf("after resume = %+v", m.Clock)
	}

	d = clockAction(t, repo, d, repository.KindMatch, sf1, "reset")
	if m := matchByID(t, d, sf1); m.Clock != nil {
		t.Fatalf("after reset = %+v", m.Clock)
	}
	if _, err := repo.Clock(ctx, d.ID, repository.KindMatch, sf1, models.ClockRequest{Action: "stop"}); !errors.Is(err, repository.ErrInvalid) {
		t.Fatalf("unknown action: err = %v, want invalid", err)
	}

	// The final is waiting for both semifinals: no clock yet.
	final := matchByLabel(t, d, "Final").ID
	if _, err := repo.Clock(ctx, d.ID, repository.KindMatch, final, models.ClockRequest{Action: "start"}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("start unready final: err = %v, want conflict", err)
	}
}

func TestLiveScoreAndResultClearsIt(t *testing.T) {
	useFakeClock(t)
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 4)
	d := createTournament(t, repo, models.CreateTournamentRequest{Name: "KO", GameType: "singles", Format: "knockout", Teams: singlesTeams(p)})
	sf1 := d.NextMatchIDs[0]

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
	for _, bad := range []models.LiveScoreRequest{{Team: "c", Delta: 1}, {Team: "a", Delta: 2}, {Team: "a"}} {
		if _, err := repo.LiveScore(ctx, d.ID, repository.KindMatch, sf1, bad); !errors.Is(err, repository.ErrInvalid) {
			t.Fatalf("%+v: err = %v, want invalid", bad, err)
		}
	}
	clockAction(t, repo, d, repository.KindMatch, sf1, "start")
	ratingsBefore := rating(t, repo, p[0])

	d = record(t, repo, d, sf1, true)
	m := matchByID(t, d, sf1)
	if m.Clock != nil || m.LiveScoreA != 0 || m.LiveScoreB != 0 {
		t.Fatalf("after result: clock %+v live %d-%d", m.Clock, m.LiveScoreA, m.LiveScoreB)
	}
	if _, err := repo.LiveScore(ctx, d.ID, repository.KindMatch, sf1, models.LiveScoreRequest{Team: "a", Delta: 1}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("tap after result: err = %v, want conflict", err)
	}
	if rating(t, repo, p[0]) == ratingsBefore {
		t.Fatal("the result should still change ratings")
	}
	if countGames(t, repo) != 1 {
		t.Fatalf("games = %d; live taps must not create games", countGames(t, repo))
	}
}

func TestRotatingClockAndLiveScore(t *testing.T) {
	c := useFakeClock(t)
	repo, ctx := setup(t)
	p := addPlayers(t, repo, 4)
	req := rotatingReq(p, 2, nil)
	req.GameMinutes = intp(4)
	d := createTournament(t, repo, req)
	g := d.NextRotatingMatchIDs[0]

	d = clockAction(t, repo, d, repository.KindRotating, g, "start")
	c.advance(time.Minute)
	d, err := repo.LiveScore(ctx, d.ID, repository.KindRotating, g, models.LiveScoreRequest{Team: "b", Delta: 1})
	if err != nil {
		t.Fatal(err)
	}
	m := rotatingByID(t, d, g)
	if m.LiveScoreB != 1 || m.Clock == nil || m.Clock.ElapsedMS != 60_000 {
		t.Fatalf("rotating live = %d-%d clock %+v", m.LiveScoreA, m.LiveScoreB, m.Clock)
	}
	// Wrong kind for the id.
	if _, err := repo.Clock(ctx, d.ID, repository.KindMatch, g, models.ClockRequest{Action: "pause"}); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("match kind on a rotating game: err = %v, want not found", err)
	}

	d, err = repo.RecordRotatingResult(ctx, d.ID, g, models.RotatingResultRequest{ScoreA: intp(10), ScoreB: intp(4)})
	if err != nil {
		t.Fatal(err)
	}
	if m := rotatingByID(t, d, g); m.Clock != nil || m.LiveScoreB != 0 {
		t.Fatalf("after result: %+v", m)
	}
	next := d.NextRotatingMatchIDs[0]
	clockAction(t, repo, d, repository.KindRotating, next, "start")

	// Undo clears the undone game's clock too.
	change, err := repo.UndoRotatingResult(ctx, d.ID, g, repository.ResultOptions{Confirm: true})
	if err != nil {
		t.Fatal(err)
	}
	if m := rotatingByID(t, change.Tournament, g); m.Clock != nil {
		t.Fatalf("after undo: clock %+v", m.Clock)
	}
	if _, err := repo.SetTournamentArchived(ctx, d.ID, true); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.Clock(ctx, d.ID, repository.KindRotating, g, models.ClockRequest{Action: "start"}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("clock on archived: err = %v, want conflict", err)
	}
}
